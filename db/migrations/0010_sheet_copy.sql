-- 0010 The Pilot sheet inside the database (FINAL-SHIFT-DESIGN.md §4, decided 18 Dec 2026).
--
-- From the shift day the tabs WF1 and WF2 use live here: same tabs, same headers in the same order, same
-- row numbers, same text. A small Sheets-like service answers n8n the way the Google Sheets API does
-- (read ranges, write cells, append rows, update rows by a key column), so WF1 and WF2 keep their logic
-- and only their sheet steps are pointed here. The CRM tables are refreshed from this copy with the
-- same loader as the nightly refresh, and CRM edits are written into it in the sheet's own format.
--
-- Empty until the shift day's final load (sheet_load_snapshot). Nothing reads it before then.

set local search_path = public;

create schema if not exists sheet;
revoke all on schema sheet from public, anon, authenticated;

create table sheet.tabs (
  name        text primary key,
  headers     text[] not null check (cardinality(headers) > 0),
  loaded_from text,                                -- snapshot id of the load that created it
  updated_at  timestamptz not null default now()
);

create table sheet.rows (
  tab         text not null references sheet.tabs(name) on delete cascade,
  row_no      int  not null check (row_no >= 2),   -- as people see it; row 1 is the headers
  cells       jsonb not null default '{}',         -- header -> text as shown (blank cells absent)
  raw         jsonb not null default '{}',         -- header -> underlying value (numbers stay numbers)
  updated_at  timestamptz not null default now(),
  updated_by  text,
  primary key (tab, row_no)
);
create index sheet_rows_deal on sheet.rows ((cells ->> 'deal_id')) where tab = 'PIPELINE';

-- Every write, one row per sheet row changed: for the shadow comparison, audits and a rollback replay.
create table sheet.changes (
  id      bigint generated always as identity primary key,
  at      timestamptz not null default now(),
  actor   text,
  tab     text not null,
  row_no  int not null,
  old     jsonb,                                   -- cells before (null for a new row)
  new     jsonb not null                           -- cells after
);
create index sheet_changes_recent on sheet.changes (at desc);

alter table sheet.tabs    enable row level security;
alter table sheet.rows    enable row level security;
alter table sheet.changes enable row level security;
grant usage on schema sheet to service_role;
grant select on sheet.tabs, sheet.rows, sheet.changes to service_role;

-- ---------- A1 notation ----------

create function sheet.col_num(letters text) returns int
  language sql immutable strict
as $$
  select sum((ascii(substr(upper(letters), i, 1)) - 64) * power(26, length(letters) - i))::int
    from generate_series(1, length(letters)) i
$$;

create function sheet.col_letters(n int) returns text
  language plpgsql immutable strict
as $$
declare s text := ''; m int := n;
begin
  while m > 0 loop
    s := chr(65 + (m - 1) % 26) || s;
    m := (m - 1) / 26;
  end loop;
  return s;
end $$;

create function sheet.quote_tab(t text) returns text
  language sql immutable strict
as $$ select case when t ~ '^[A-Za-z0-9_]+$' then t else '''' || replace(t, '''', '''''') || '''' end $$;

-- 'TAB'!A1:AK20000, TAB!A:AI, TAB!AB12, TAB → tab and bounds (null = open).
create function sheet.parse_range(rng text, out tab text, out c1 int, out r1 int, out c2 int, out r2 int)
  language plpgsql immutable
as $$
declare m text[]; cellpart text;
begin
  m := regexp_match(btrim(rng), '^(?:''((?:[^'']|'''')+)''|([^!]+))(?:!(.*))?$');
  if m is null then raise exception 'Unable to parse range: %', rng using errcode = '22023'; end if;
  tab := coalesce(replace(m[1], '''''', ''''), m[2]);
  cellpart := upper(coalesce(m[3], ''));
  if cellpart = '' then return; end if;
  m := regexp_match(cellpart, '^([A-Z]*)([0-9]*)(?::([A-Z]*)([0-9]*))?$');
  if m is null or (m[1] = '' and m[2] = '') then raise exception 'Unable to parse range: %', rng using errcode = '22023'; end if;
  c1 := case when m[1] <> '' then sheet.col_num(m[1]) end;
  r1 := case when m[2] <> '' then m[2]::int end;
  if m[3] is null and m[4] is null then          -- a single cell or a single column/row
    c2 := c1; r2 := r1;
  else
    c2 := case when m[3] <> '' then sheet.col_num(m[3]) end;
    r2 := case when m[4] <> '' then m[4]::int end;
  end if;
end $$;

-- A value as the Sheets API stores it with valueInputOption RAW: text, numbers as written, booleans TRUE/FALSE.
create function sheet.as_text(v jsonb) returns text
  language sql immutable
as $$
  select case jsonb_typeof(v)
           when 'string'  then v #>> '{}'
           when 'number'  then v #>> '{}'
           when 'boolean' then upper(v #>> '{}')
           else null end
$$;

-- Drop trailing empty strings, as the Sheets API does for each row.
create function sheet.rtrim_row(a text[]) returns text[]
  language plpgsql immutable
as $$
declare n int := coalesce(cardinality(a), 0);
begin
  while n > 0 and coalesce(a[n], '') = '' loop n := n - 1; end loop;
  return a[1:n];
end $$;

-- ---------- Read: values:batchGet ----------

create function public.sheet_batch_get(ranges text[], value_render text default 'FORMATTED_VALUE')
  returns jsonb
  language plpgsql stable security definer
  set search_path = public
as $$
declare
  rng text; p record; hdr text[]; ncols int; last_row int; c_from int; c_to int; r_from int; r_to int;
  vals jsonb; out jsonb := '[]';
begin
  foreach rng in array ranges loop
    select * into p from sheet.parse_range(rng);
    select headers into hdr from sheet.tabs where name = p.tab;
    if hdr is null then raise exception 'Unable to parse range: %', rng using errcode = '22023'; end if;
    ncols := cardinality(hdr);
    select coalesce(max(row_no), 1) into last_row from sheet.rows where tab = p.tab;
    c_from := coalesce(p.c1, 1);
    c_to   := least(coalesce(p.c2, ncols), ncols);
    r_from := coalesce(p.r1, 1);
    r_to   := least(coalesce(p.r2, last_row), last_row);

    with grid as (
      select r,
             case when r = 1 then hdr[c_from:c_to]
                  else (select array_agg(coalesce(x.cells ->> h, '') order by i)
                          from unnest(hdr[c_from:c_to]) with ordinality u(h, i))
             end as texts,
             case when r > 1 and value_render = 'UNFORMATTED_VALUE' then
               (select jsonb_agg(coalesce(x.raw -> h, to_jsonb(coalesce(x.cells ->> h, ''))) order by i)
                  from unnest(hdr[c_from:c_to]) with ordinality u(h, i))
             end as raws
        from generate_series(r_from, r_to) r
        left join sheet.rows x on x.tab = p.tab and x.row_no = r
    ), trimmed as (
      select r, sheet.rtrim_row(texts) t, raws from grid
    ), last_nonempty as (
      select coalesce(max(r), r_from - 1) lr from trimmed where cardinality(t) > 0
    )
    select coalesce(jsonb_agg(
             case when raws is not null then
               (select coalesce(jsonb_agg(e order by o), '[]') from jsonb_array_elements(raws) with ordinality j(e, o)
                 where o <= cardinality(t))
             else to_jsonb(coalesce(t, '{}'::text[])) end
             order by r), '[]')
      into vals
      from trimmed, last_nonempty where r <= lr;

    out := out || jsonb_build_array(jsonb_build_object(
      'range', sheet.quote_tab(p.tab) || '!' || sheet.col_letters(c_from) || r_from || ':' || sheet.col_letters(c_to)
               || greatest(coalesce(p.r2, last_row), r_from),
      'majorDimension', 'ROWS',
      'values', vals));
  end loop;
  return jsonb_build_object('valueRanges', out);
end $$;

-- ---------- Write helpers ----------

-- Set one row's cells from header -> value pairs; blank values clear the cell. Records the change.
create function sheet.put_row(p_tab text, p_row int, p_values jsonb, p_actor text) returns boolean
  language plpgsql
  set search_path = public
as $$
declare
  cur sheet.rows; new_cells jsonb; new_raw jsonb; k text; v jsonb; t text;
begin
  select * into cur from sheet.rows where tab = p_tab and row_no = p_row for update;
  new_cells := coalesce(cur.cells, '{}');
  new_raw := coalesce(cur.raw, '{}');
  for k, v in select * from jsonb_each(p_values) loop
    if v is null or jsonb_typeof(v) = 'null' then continue; end if;   -- null leaves the cell as it is
    t := sheet.as_text(v);
    if t is null then raise exception 'Invalid value for %: %', k, v using errcode = '22023'; end if;
    if t = '' then
      new_cells := new_cells - k; new_raw := new_raw - k;
    else
      new_cells := new_cells || jsonb_build_object(k, t);
      new_raw := new_raw || jsonb_build_object(k, case when jsonb_typeof(v) in ('number','boolean') then v else to_jsonb(t) end);
    end if;
  end loop;
  if cur.tab is not null and new_cells = cur.cells then return false; end if;
  insert into sheet.rows (tab, row_no, cells, raw, updated_at, updated_by)
  values (p_tab, p_row, new_cells, new_raw, now(), p_actor)
  on conflict (tab, row_no) do update set cells = excluded.cells, raw = excluded.raw,
                                          updated_at = excluded.updated_at, updated_by = excluded.updated_by;
  insert into sheet.changes (actor, tab, row_no, old, new) values (p_actor, p_tab, p_row, cur.cells, new_cells);
  return true;
end $$;

-- Write a grid of values starting at a cell, the way values:update / batchUpdate does.
create function sheet.put_grid(p_tab text, p_row int, p_col int, p_values jsonb, p_actor text,
                               out cells_written int, out rows_changed int)
  language plpgsql
  set search_path = public
as $$
declare hdr text[]; line jsonb; i int := 0; j int; obj jsonb; v jsonb;
begin
  cells_written := 0; rows_changed := 0;
  select headers into hdr from sheet.tabs where name = p_tab;
  for line in select e from jsonb_array_elements(p_values) e loop
    obj := '{}'; j := 0;
    for v in select e from jsonb_array_elements(line) e loop
      if p_col + j > cardinality(hdr) then
        raise exception 'Range %!% is beyond the last column (%)', p_tab, sheet.col_letters(p_col + j), sheet.col_letters(cardinality(hdr))
          using errcode = '22023';
      end if;
      if p_row + i = 1 then
        if sheet.as_text(v) is distinct from hdr[p_col + j] then
          raise exception 'The header row of % cannot be changed', p_tab using errcode = '22023';
        end if;
      else
        obj := obj || jsonb_build_object(hdr[p_col + j], v);
        cells_written := cells_written + 1;
      end if;
      j := j + 1;
    end loop;
    if p_row + i > 1 and obj <> '{}' and sheet.put_row(p_tab, p_row + i, obj, p_actor) then
      rows_changed := rows_changed + 1;
    end if;
    i := i + 1;
  end loop;
end $$;

-- ---------- Write: values:batchUpdate (RAW) ----------
-- data: [{"range": "PIPELINE!AB12", "values": [["Yes"]]}, ...]. All or nothing.
create function public.sheet_batch_update(data jsonb, actor text default null)
  returns jsonb
  language plpgsql security definer
  set search_path = public
as $$
declare d jsonb; p record; w record; total int := 0; rows_total int := 0;
begin
  for d in select e from jsonb_array_elements(data) e loop
    select * into p from sheet.parse_range(d ->> 'range');
    perform 1 from sheet.tabs where name = p.tab for update;
    if not found then raise exception 'Unable to parse range: %', d ->> 'range' using errcode = '22023'; end if;
    select * into w from sheet.put_grid(p.tab, coalesce(p.r1, 1), coalesce(p.c1, 1), d -> 'values', coalesce(actor, 'n8n'));
    total := total + w.cells_written; rows_total := rows_total + w.rows_changed;
  end loop;
  return jsonb_build_object('totalUpdatedCells', total, 'totalUpdatedRows', rows_total);
end $$;

-- ---------- Write: values:append ----------
-- Rows go after the last row of the tab, whatever row the range names (as the Sheets API's table
-- detection does for these tabs). values: [["D10001", "Startup", ...], ...] starting at the range's column.
create function public.sheet_append(rng text, "values" jsonb, actor text default null)
  returns jsonb
  language plpgsql security definer
  set search_path = public
as $$
declare p record; start_row int; w record;
begin
  select * into p from sheet.parse_range(rng);
  perform 1 from sheet.tabs where name = p.tab for update;
  if not found then raise exception 'Unable to parse range: %', rng using errcode = '22023'; end if;
  select coalesce(max(row_no), 1) + 1 into start_row from sheet.rows where tab = p.tab;
  select * into w from sheet.put_grid(p.tab, start_row, coalesce(p.c1, 1), "values", coalesce(actor, 'n8n'));
  return jsonb_build_object('updates', jsonb_build_object(
    'updatedRange', sheet.quote_tab(p.tab) || '!' || sheet.col_letters(coalesce(p.c1, 1)) || start_row || ':'
                    || sheet.col_letters(coalesce(p.c1, 1) + greatest(coalesce((select max(jsonb_array_length(e)) from jsonb_array_elements("values") e), 1), 1) - 1)
                    || (start_row + jsonb_array_length("values") - 1),
    'updatedRows', jsonb_array_length("values"),
    'updatedCells', w.cells_written));
end $$;

-- ---------- Write: update rows matched on a key column (n8n's Google Sheets "update" step) ----------
-- rows: [{"deal_id": "D10001", "next_action": "Follow-up 1", ...}]. Every key must be a column of the tab
-- (like n8n's "error on extra data"). Each object updates every row whose key column equals its value.
create function public.sheet_update_rows(p_tab text, key_column text, rows jsonb, actor text default null)
  returns jsonb
  language plpgsql security definer
  set search_path = public
as $$
declare hdr text[]; obj jsonb; extra text; keyval text; r int; n_updated int := 0; unmatched jsonb := '[]';
begin
  select headers into hdr from sheet.tabs where name = p_tab for update;
  if hdr is null then raise exception 'Sheet tab % does not exist', p_tab using errcode = '22023'; end if;
  if key_column <> all (hdr) then raise exception 'Column % is not in %', key_column, p_tab using errcode = '22023'; end if;
  for obj in select e from jsonb_array_elements(rows) e loop
    select k into extra from jsonb_object_keys(obj) k where k <> all (hdr) limit 1;
    if extra is not null then raise exception 'Column % is not in %', extra, p_tab using errcode = '22023'; end if;
    keyval := sheet.as_text(obj -> key_column);
    if coalesce(keyval, '') = '' then raise exception 'Every row needs a value for %', key_column using errcode = '22023'; end if;
    perform 1 from sheet.rows where tab = p_tab and cells ->> key_column = keyval;
    if not found then unmatched := unmatched || to_jsonb(keyval); continue; end if;
    for r in select row_no from sheet.rows where tab = p_tab and cells ->> key_column = keyval order by row_no loop
      if sheet.put_row(p_tab, r, obj - key_column, coalesce(actor, 'n8n')) then n_updated := n_updated + 1; end if;
    end loop;
  end loop;
  return jsonb_build_object('updatedRows', n_updated, 'unmatched', unmatched);
end $$;

-- ---------- Write: append rows given as header -> value objects (logs) ----------
create function public.sheet_append_rows(p_tab text, rows jsonb, actor text default null)
  returns jsonb
  language plpgsql security definer
  set search_path = public
as $$
declare hdr text[]; obj jsonb; extra text; next_row int; n int := 0;
begin
  select headers into hdr from sheet.tabs where name = p_tab for update;
  if hdr is null then raise exception 'Sheet tab % does not exist', p_tab using errcode = '22023'; end if;
  select coalesce(max(row_no), 1) + 1 into next_row from sheet.rows where tab = p_tab;
  for obj in select e from jsonb_array_elements(rows) e loop
    select k into extra from jsonb_object_keys(obj) k where k <> all (hdr) limit 1;
    if extra is not null then raise exception 'Column % is not in %', extra, p_tab using errcode = '22023'; end if;
    perform sheet.put_row(p_tab, next_row, obj, coalesce(actor, 'n8n'));
    next_row := next_row + 1; n := n + 1;
  end loop;
  return jsonb_build_object('appendedRows', n);
end $$;

-- ---------- Load the copy from a sheet snapshot (the shift day's final load) ----------
-- Replaces the named tabs with the snapshot's rows, headers and row numbers. Tabs not in the list are
-- left alone. Returns tab -> rows loaded.
create function public.sheet_load_snapshot(p_snapshot text, p_tabs text[])
  returns jsonb
  language plpgsql security definer
  set search_path = public
as $$
declare t text; hdr text[]; n int; out jsonb := '{}';
begin
  foreach t in array p_tabs loop
    select array(select jsonb_array_elements_text(tabs -> t -> 'headers')) into hdr
      from staging.snapshots where id = p_snapshot;
    if hdr is null or cardinality(hdr) = 0 then
      raise exception 'Snapshot % has no tab %', p_snapshot, t using errcode = '22023';
    end if;
    delete from sheet.rows where tab = t;
    insert into sheet.tabs (name, headers, loaded_from) values (t, hdr, p_snapshot)
    on conflict (name) do update set headers = excluded.headers, loaded_from = excluded.loaded_from, updated_at = now();
    insert into sheet.rows (tab, row_no, cells, raw, updated_by)
    select t, sheet_row, cells, raw, 'load:' || p_snapshot
      from staging.raw_rows where snapshot_id = p_snapshot and tab = t and sheet_row >= 2;
    get diagnostics n = row_count;
    out := out || jsonb_build_object(t, n);
  end loop;
  return out;
end $$;

-- ---------- Snapshot of the copy, so the nightly loader can refresh the CRM tables from it ----------
create function public.sheet_take_snapshot() returns text
  language plpgsql security definer
  set search_path = public
as $$
declare snap text := 'db-' || to_char(clock_timestamp() at time zone 'UTC', 'YYYYMMDD"T"HH24MISSMS"Z"');
begin
  insert into staging.snapshots (id, sheet_id, taken_at, sha256, tabs)
  select snap, 'database', now(),
         (select md5(coalesce(string_agg(tab || row_no || cells::text, '' order by tab, row_no), '')) from sheet.rows),
         jsonb_object_agg(t.name, jsonb_build_object(
           'rows', (select count(*) from sheet.rows r where r.tab = t.name),
           'headers', to_jsonb(t.headers)))
    from sheet.tabs t;
  insert into staging.raw_rows (snapshot_id, tab, sheet_row, cells, raw, row_hash)
  select snap, tab, row_no, cells, raw, md5(cells::text) from sheet.rows;
  return snap;
end $$;

-- ---------- Only the server and n8n's service credential may call these ----------
revoke all on all functions in schema sheet from public, anon, authenticated;
revoke all on function public.sheet_batch_get(text[], text) from public, anon, authenticated;
revoke all on function public.sheet_batch_update(jsonb, text) from public, anon, authenticated;
revoke all on function public.sheet_append(text, jsonb, text) from public, anon, authenticated;
revoke all on function public.sheet_update_rows(text, text, jsonb, text) from public, anon, authenticated;
revoke all on function public.sheet_append_rows(text, jsonb, text) from public, anon, authenticated;
revoke all on function public.sheet_load_snapshot(text, text[]) from public, anon, authenticated;
revoke all on function public.sheet_take_snapshot() from public, anon, authenticated;
grant execute on function public.sheet_batch_get(text[], text) to service_role;
grant execute on function public.sheet_batch_update(jsonb, text) to service_role;
grant execute on function public.sheet_append(text, jsonb, text) to service_role;
grant execute on function public.sheet_update_rows(text, text, jsonb, text) to service_role;
grant execute on function public.sheet_append_rows(text, jsonb, text) to service_role;
grant execute on function public.sheet_load_snapshot(text, text[]) to service_role;
grant execute on function public.sheet_take_snapshot() to service_role;
