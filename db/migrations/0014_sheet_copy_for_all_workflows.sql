-- 0014 The sheet copy serves every live workflow (19 Dec 2026, the shift day).
--
-- The team's write access to the Pilot sheet ended on 19 Dec, so every tab the live workflows use moves
-- into the copy at once, not only the tabs of WF1 and WF2. This adds what those workflows need:
--   sheet_get          one range, in the shape of the Sheets API's values.get
--   sheet_read_rows    a whole tab as one object per row, in the shape of n8n's "Get rows" step
--   sheet_update_rows  can match on row_number, can insist on a match, and like n8n's step it updates
--                      only the first row with the key (a shared deal_id must never mark two deals)
--   sheet_append_rows  can ignore columns the tab doesn't have (n8n's "ignore extra data")
--   sheet_batch_update answers with responses[].updatedRange, as the Sheets API does
-- A row whose last cell is blanked is removed, so appends go after the last row that holds something, as
-- in Google Sheets. The refresh snapshots keep to the eight tabs the loader reads.

set local search_path = public;

create function public.sheet_get(rng text, value_render text default 'FORMATTED_VALUE') returns jsonb
  language sql stable security definer
  set search_path = public
as $$ select public.sheet_batch_get(array[rng], value_render) -> 'valueRanges' -> 0 $$;

create or replace function sheet.put_row(p_tab text, p_row int, p_values jsonb, p_actor text) returns boolean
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
  if new_cells = coalesce(cur.cells, '{}') then return false; end if;
  if new_cells = '{}' then
    delete from sheet.rows where tab = p_tab and row_no = p_row;
  else
    insert into sheet.rows (tab, row_no, cells, raw, updated_at, updated_by)
    values (p_tab, p_row, new_cells, new_raw, now(), p_actor)
    on conflict (tab, row_no) do update set cells = excluded.cells, raw = excluded.raw,
                                            updated_at = excluded.updated_at, updated_by = excluded.updated_by;
  end if;
  insert into sheet.changes (actor, tab, row_no, old, new) values (p_actor, p_tab, p_row, cur.cells, new_cells);
  return true;
end $$;

-- data: [{"range": "PIPELINE!AB12", "values": [["Yes"]]}, ...]. All or nothing.
create or replace function public.sheet_batch_update(data jsonb, actor text default null)
  returns jsonb
  language plpgsql security definer
  set search_path = public
as $$
declare
  d jsonb; p record; w record; total int := 0; rows_total int := 0; n_cols int;
  tabs text[] := '{}'; resp jsonb[] := '{}';
begin
  for d in select e from jsonb_array_elements(coalesce(data, '[]')) e loop
    select * into p from sheet.parse_range(d ->> 'range');
    if p.tab <> all (tabs) then
      perform 1 from sheet.tabs where name = p.tab for update;
      if not found then raise exception 'Unable to parse range: %', d ->> 'range' using errcode = '22023'; end if;
      tabs := tabs || p.tab;
    end if;
    select * into w from sheet.put_grid(p.tab, coalesce(p.r1, 1), coalesce(p.c1, 1), d -> 'values', coalesce(actor, 'n8n'));
    total := total + w.cells_written; rows_total := rows_total + jsonb_array_length(d -> 'values');
    select coalesce(max(jsonb_array_length(e)), 1) into n_cols from jsonb_array_elements(d -> 'values') e;
    resp := resp || jsonb_build_object(
      'updatedRange', sheet.quote_tab(p.tab) || '!' || sheet.col_letters(coalesce(p.c1, 1)) || coalesce(p.r1, 1)
        || case when n_cols > 1 or jsonb_array_length(d -> 'values') > 1 then
             ':' || sheet.col_letters(coalesce(p.c1, 1) + greatest(n_cols, 1) - 1) || (coalesce(p.r1, 1) + jsonb_array_length(d -> 'values') - 1)
           else '' end,
      'updatedRows', jsonb_array_length(d -> 'values'), 'updatedCells', w.cells_written);
  end loop;
  return jsonb_build_object('totalUpdatedSheets', cardinality(tabs), 'totalUpdatedRows', rows_total,
                            'totalUpdatedCells', total, 'responses', to_jsonb(resp));
end $$;

-- Every column is present (blank = ''), plus row_number. Numbers come back as numbers; dates as shown.
create function public.sheet_read_rows(p_tab text) returns jsonb
  language plpgsql stable security definer
  set search_path = public
as $$
declare hdr text[]; out jsonb;
begin
  select headers into hdr from sheet.tabs where name = p_tab;
  if hdr is null then raise exception 'Sheet tab % does not exist', p_tab using errcode = '22023'; end if;
  select coalesce(jsonb_agg(
           jsonb_build_object('row_number', r.row_no) ||
           (select jsonb_object_agg(h, case
                     when jsonb_typeof(r.raw -> h) in ('number', 'boolean')
                      and (r.cells ->> h) !~ '\d{4}-\d{1,2}-\d{1,2}|\d[/:]\d|[A-Za-z]{3}' then r.raw -> h
                     when jsonb_typeof(r.raw -> h) = 'boolean' then r.raw -> h
                     else to_jsonb(coalesce(r.cells ->> h, '')) end)
              from unnest(hdr) h)
           order by r.row_no), '[]')
    into out from sheet.rows r where r.tab = p_tab and r.cells <> '{}';
  return out;
end $$;

drop function public.sheet_update_rows(text, text, jsonb, text);
create function public.sheet_update_rows(p_tab text, key_column text, rows jsonb, actor text default null,
                                         must_match boolean default false)
  returns jsonb
  language plpgsql security definer
  set search_path = public
as $$
declare hdr text[]; obj jsonb; extra text; keyval text; r int; n_updated int := 0; n_matched int := 0; unmatched jsonb := '[]';
begin
  select headers into hdr from sheet.tabs where name = p_tab for update;
  if hdr is null then raise exception 'Sheet tab % does not exist', p_tab using errcode = '22023'; end if;
  if key_column <> 'row_number' and key_column <> all (hdr) then
    raise exception 'Column % is not in %', key_column, p_tab using errcode = '22023';
  end if;
  for obj in select e from jsonb_array_elements(rows) e loop
    select k into extra from jsonb_object_keys(obj) k where k <> all (hdr) and k <> 'row_number' limit 1;
    if extra is not null then raise exception 'Column % is not in %', extra, p_tab using errcode = '22023'; end if;
    keyval := sheet.as_text(obj -> key_column);
    if coalesce(keyval, '') = '' then raise exception 'Every row needs a value for %', key_column using errcode = '22023'; end if;
    if key_column = 'row_number' then
      if keyval !~ '^\d+$' then raise exception 'row_number must be a whole number, got %', keyval using errcode = '22023'; end if;
      select row_no into r from sheet.rows where tab = p_tab and row_no = keyval::int;
    else
      select min(row_no) into r from sheet.rows where tab = p_tab and cells ->> key_column = keyval;
    end if;
    if r is null then
      if must_match then raise exception 'No row in % has % = %', p_tab, key_column, keyval using errcode = 'P0002'; end if;
      unmatched := unmatched || to_jsonb(keyval); continue;
    end if;
    n_matched := n_matched + 1;
    if sheet.put_row(p_tab, r, obj - key_column - 'row_number', coalesce(actor, 'n8n')) then n_updated := n_updated + 1; end if;
  end loop;
  return jsonb_build_object('updatedRows', n_updated, 'matchedRows', n_matched, 'unmatched', unmatched);
end $$;

drop function public.sheet_append_rows(text, jsonb, text);
create function public.sheet_append_rows(p_tab text, rows jsonb, actor text default null, ignore_extra boolean default false)
  returns jsonb
  language plpgsql security definer
  set search_path = public
as $$
declare hdr text[]; obj jsonb; extra text; next_row int; first_row int; n int := 0;
begin
  select headers into hdr from sheet.tabs where name = p_tab for update;
  if hdr is null then raise exception 'Sheet tab % does not exist', p_tab using errcode = '22023'; end if;
  select coalesce(max(row_no), 1) + 1 into next_row from sheet.rows where tab = p_tab;
  first_row := next_row;
  for obj in select e from jsonb_array_elements(rows) e loop
    if ignore_extra then
      select coalesce(jsonb_object_agg(k, v), '{}') into obj from jsonb_each(obj) x(k, v) where k = any (hdr);
    end if;
    select k into extra from jsonb_object_keys(obj) k where k <> all (hdr) limit 1;
    if extra is not null then raise exception 'Column % is not in %', extra, p_tab using errcode = '22023'; end if;
    perform sheet.put_row(p_tab, next_row, obj, coalesce(actor, 'n8n'));
    next_row := next_row + 1; n := n + 1;
  end loop;
  return jsonb_build_object('appendedRows', n, 'firstRow', case when n > 0 then first_row end);
end $$;

-- The refresh reads eight tabs; the logs and the rest would only make every snapshot ten times larger.
create or replace function public.sheet_take_snapshot() returns text
  language plpgsql security definer
  set search_path = public
as $$
declare
  snap text := 'db-' || to_char(clock_timestamp() at time zone 'UTC', 'YYYYMMDD"T"HH24MISSMS"Z"');
  loader_tabs constant text[] := array['CONFIG','STARTUPS','STARTUP_PROFILE','INVESTORS','INVESTOR_CRITERIA','PIPELINE','Founders Info','TEMPLATES'];
begin
  insert into staging.snapshots (id, sheet_id, taken_at, sha256, tabs)
  select snap, 'database', now(),
         (select md5(coalesce(string_agg(tab || row_no || cells::text, '' order by tab, row_no), ''))
            from sheet.rows where tab = any (loader_tabs)),
         jsonb_object_agg(t.name, jsonb_build_object(
           'rows', (select count(*) from sheet.rows r where r.tab = t.name),
           'headers', to_jsonb(t.headers)))
    from sheet.tabs t where t.name = any (loader_tabs);
  insert into staging.raw_rows (snapshot_id, tab, sheet_row, cells, raw, row_hash)
  select snap, tab, row_no, cells, raw, md5(cells::text) from sheet.rows where tab = any (loader_tabs);
  return snap;
end $$;

revoke all on function public.sheet_get(text, text) from public, anon, authenticated;
revoke all on function public.sheet_read_rows(text) from public, anon, authenticated;
revoke all on function public.sheet_update_rows(text, text, jsonb, text, boolean) from public, anon, authenticated;
revoke all on function public.sheet_append_rows(text, jsonb, text, boolean) from public, anon, authenticated;
grant execute on function public.sheet_get(text, text) to service_role;
grant execute on function public.sheet_read_rows(text) to service_role;
grant execute on function public.sheet_update_rows(text, text, jsonb, text, boolean) to service_role;
grant execute on function public.sheet_append_rows(text, jsonb, text, boolean) to service_role;
