-- The loader's rules: sheet snapshot (staging.raw_rows) -> v1 tables.
-- Re-created at the start of every run (create or replace), so the rules live in git and a
-- rehearsal and the real run use exactly the same code.
--
-- Principles (migration runbook §1, §3):
--   * Re-runnable: upsert on the sheet's own keys; unchanged rows are skipped.
--   * No row disappears: every sheet row gets one outcome (loaded/merged/quarantined/excluded).
--   * Never guess: a value no rule recognises sends the row to the review list.
--   * Never overwrite: existing startup/investor values are only filled where blank; an
--     investor thesis edited in the portal or by the team (source <> 'import') is left alone.
--   * Startups and investors are matched to the rows today's syncs keep; the loader never
--     creates or renames them.

-- ---------- small helpers ----------

create or replace function migration.cell(c jsonb, k text) returns text
  language sql immutable as $$ select nullif(btrim(c ->> k), '') $$;

create or replace function migration.norm(t text) returns text
  language sql immutable as $$ select nullif(lower(regexp_replace(btrim(t), '\s+', ' ', 'g')), '') $$;

-- Yes/yes/YES/TRUE/Y -> true; No/blank -> false; anything else -> null (caller decides).
create or replace function migration.yes(t text) returns boolean
  language sql immutable as $$
  select case
    when t is null or btrim(t) = '' then false
    when lower(btrim(t)) in ('yes','y','true','done','sent','✓') then true
    when lower(btrim(t)) in ('no','n','false') then false
  end $$;

-- 'YYYY-MM-DD' (optionally with a time), or a sheet serial number; else null.
create or replace function migration.to_date(t text) returns date
  language plpgsql immutable as $$
begin
  if t ~ '^\s*\d{4}-\d{2}-\d{2}' then return substr(btrim(t), 1, 10)::date;
  elsif t ~ '^\s*\d{5}(\.\d+)?\s*$' then return date '1899-12-30' + floor(t::numeric)::int;
  end if;
  return null;
exception when others then return null;
end $$;

create or replace function migration.ist(d date) returns timestamptz
  language sql immutable as $$ select (d::timestamp at time zone 'Asia/Kolkata') $$;

-- An amount in INR crore. 'INR 8 Cr' -> 8; 'US$1M' -> converted at app_config fx_usd_inr;
-- a range takes its lower end. Returns null for 'Undisclosed' and anything unreadable.
create or replace function migration.to_cr(t text) returns numeric
  language plpgsql stable as $$
declare n numeric; fx numeric := coalesce((select (value #>> '{}')::numeric from public.app_config
                                              where key = 'fx_usd_inr'), 100);
begin
  if t is null then return null; end if;
  n := (regexp_match(replace(t, ',', ''), '(\d+(\.\d+)?)'))[1]::numeric;
  if n is null then return null; end if;
  if t ~* '(us\$|usd|\$)' then
    if t ~* '\d\s*(m|mn|million)\b' then return round(n * fx / 10, 3);         -- US$ millions
    elsif t ~* '\d\s*(k|thousand)\b' then return round(n * fx / 10000, 3);    -- US$ thousands
    else return round(n * fx / 10000000, 3);                                  -- plain dollars
    end if;
  end if;
  if t ~* '\d\s*(l|lakh|lakhs|lac)\b' then return round(n / 100, 3); end if;
  return n;
end $$;

create or replace function migration.split_list(t text) returns text[]
  language sql immutable as $$
  select coalesce(array_agg(x order by o) filter (where x <> ''), '{}')
    from unnest(regexp_split_to_array(coalesce(t, ''), '\s*[,;|]\s*')) with ordinality u(x, o) $$;

create or replace function migration.emails(t text) returns text[]
  language sql immutable as $$
  select coalesce(array_agg(lower(x) order by o) filter (where x ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'), '{}')
    from unnest(regexp_split_to_array(coalesce(t, ''), '[\s,;]+')) with ordinality u(x, o) $$;

create or replace function migration.team_id(t text) returns smallint
  language sql stable as $$
  select coalesce(
    (select id from public.team_members where lower(display_name) = migration.norm(t)),
    (select team_member_id from migration.team_alias where alias = migration.norm(t))) $$;

-- Letters and digits only: 'Twil Tech' = 'TwilTech' = 'twil-tech'.
create or replace function migration.key(t text) returns text
  language sql immutable as $$ select nullif(regexp_replace(lower(coalesce(t, '')), '[^a-z0-9]', '', 'g'), '') $$;

-- Exact name, then a known alias, then the letters-and-digits key if exactly one startup has it.
create or replace function migration.startup_id(t text) returns bigint
  language sql stable as $$
  select coalesce(
    (select id from public.startups where lower(btrim(name)) = migration.norm(t)),
    (select startup_id from public.startup_aliases where lower(alias) = migration.norm(t)),
    (select min(id) from public.startups where migration.key(name) = migration.key(t)
      having count(*) = 1)) $$;

-- Same for investors (the sheet's investor label, as today's sync stores it in investors.name).
create or replace function migration.investor_id(t text) returns bigint
  language sql stable as $$
  select coalesce(
    (select id from public.investors where lower(btrim(name)) = migration.norm(t)),
    (select min(id) from public.investors where migration.key(name) = migration.key(t)
      having count(*) = 1)) $$;

-- ---------- the run ----------

create or replace function migration.run_load(p_snapshot text)
  returns table (step text, detail text)
  language plpgsql
  set search_path = public
as $$
#variable_conflict use_column
declare
  n int;
  chk record;
  taken timestamptz;
begin
  perform set_config('app.actor', 'sheet-loader', true);
  if not exists (select 1 from staging.snapshots where id = p_snapshot) then
    raise exception 'snapshot % not landed', p_snapshot;
  end if;
  taken := (select taken_at from staging.snapshots where id = p_snapshot);
  delete from migration.row_outcomes where snapshot_id = p_snapshot;
  delete from migration.issues       where snapshot_id = p_snapshot;
  delete from migration.checks       where snapshot_id = p_snapshot;

  -- ===== 1. Team members (CONFIG OWNER_* rows) =====
  insert into team_members (display_name)
  select distinct migration.cell(cells, 'value')
    from staging.raw_rows
   where snapshot_id = p_snapshot and tab = 'CONFIG'
     and migration.cell(cells, 'setting') ~ '^OWNER_[A-Z]$' and migration.cell(cells, 'value') is not null
  on conflict (display_name) do nothing;
  get diagnostics n = row_count;

  insert into migration.row_outcomes
  select p_snapshot, 'CONFIG', sheet_row,
         case when migration.cell(cells, 'setting') ~ '^OWNER_[A-Z]$' then 'loaded' else 'excluded' end,
         case when migration.cell(cells, 'setting') ~ '^OWNER_[A-Z]$' then 'team_members'
              else 'stays in the sheet until the CONFIG wave' end
    from staging.raw_rows where snapshot_id = p_snapshot and tab = 'CONFIG';
  step := 'team'; detail := format('%s new team members', n); return next;

  -- ===== 2. Startups (fill blanks on the rows today's sync keeps) =====
  create temp table s_in on commit drop as
  select sheet_row, cells, migration.startup_id(migration.cell(cells, 'startup')) as sid
    from staging.raw_rows where snapshot_id = p_snapshot and tab = 'STARTUPS';

  insert into migration.issues (snapshot_id, tab, sheet_row, severity, rule, detail, value)
  select p_snapshot, 'STARTUPS', sheet_row, 'quarantine', 'startup_not_in_database',
         'No startup with this name in the database (today''s sync has not created it)', migration.cell(cells, 'startup')
    from s_in where sid is null;

  update startups s set
    owner_id             = coalesce(s.owner_id, migration.team_id(migration.cell(i.cells, 'owner'))),
    desk                 = coalesce(s.desk, upper(migration.cell(i.cells, 'desk'))),
    raise_inr_cr         = coalesce(s.raise_inr_cr, migration.to_cr(migration.cell(i.cells, 'raise_inr_cr'))),
    recommended_raise_cr = coalesce(s.recommended_raise_cr, migration.to_cr(migration.cell(i.cells, 'recommended_raise_cr'))),
    send_day             = coalesce(s.send_day, case when migration.cell(i.cells, 'send_day') ~ '^[1-5]$'
                                                     then migration.cell(i.cells, 'send_day')::smallint end),
    lifecycle_status     = coalesce(s.lifecycle_status,
                             case migration.yes(migration.cell(i.cells, 'active'))
                               when true then 'active' when false then 'paused' end),
    pause_reason         = coalesce(s.pause_reason, migration.cell(i.cells, 'pause_reason')),
    original_amounts     = s.original_amounts || jsonb_strip_nulls(jsonb_build_object(
                             'raise_inr_cr', migration.cell(i.cells, 'raise_inr_cr'),
                             'recommended_raise_cr', migration.cell(i.cells, 'recommended_raise_cr')))
    from s_in i where i.sid = s.id;

  insert into migration.issues (snapshot_id, tab, sheet_row, severity, rule, detail, value)
  select p_snapshot, 'STARTUPS', sheet_row, 'warning', 'owner_unknown',
         'Owner spelling is not a team member or a known alias; owner left blank', migration.cell(cells, 'owner')
    from s_in where sid is not null and migration.cell(cells, 'owner') is not null
     and migration.team_id(migration.cell(cells, 'owner')) is null;
  insert into migration.issues (snapshot_id, tab, sheet_row, severity, rule, detail, value)
  select p_snapshot, 'STARTUPS', sheet_row, 'warning', 'raise_unreadable',
         'Raise amount could not be read as INR crore; kept as written only', migration.cell(cells, 'raise_inr_cr')
    from s_in where sid is not null and migration.cell(cells, 'raise_inr_cr') is not null
     and migration.to_cr(migration.cell(cells, 'raise_inr_cr')) is null
     and migration.cell(cells, 'raise_inr_cr') !~* '^\s*(undisclosed|n/?a|tbd|-)\s*$';

  insert into migration.id_map
  select distinct on (1, 2) 'STARTUPS', migration.norm(migration.cell(cells, 'startup')), 'startups', sid, p_snapshot
    from s_in where sid is not null order by 1, 2, sheet_row
  on conflict (tab, legacy_key) do update set new_id = excluded.new_id, snapshot_id = excluded.snapshot_id;

  insert into migration.row_outcomes
  select p_snapshot, 'STARTUPS', sheet_row,
         case when sid is null then 'quarantined'
              when sheet_row = min(sheet_row) over (partition by sid) then 'loaded' else 'merged' end,
         case when sid is null then null else 'startup ' || sid end
    from s_in;
  get diagnostics n = row_count;
  step := 'startups'; detail := format('%s rows, %s matched', n, (select count(*) from s_in where sid is not null)); return next;

  -- ===== 3. Investors and their contacts =====
  create temp table i_in on commit drop as
  select sheet_row, cells,
         migration.investor_id(migration.cell(cells, 'investor')) as iid,
         migration.emails(migration.cell(cells, 'email')) as emails,
         migration.split_list(migration.cell(cells, 'contact_person')) as names,
         migration.emails(migration.cell(cells, 'cc')) as cc
    from staging.raw_rows where snapshot_id = p_snapshot and tab = 'INVESTORS';

  insert into migration.issues (snapshot_id, tab, sheet_row, severity, rule, detail, value)
  select p_snapshot, 'INVESTORS', sheet_row, 'quarantine', 'investor_not_in_database',
         'No investor with this name in the database (today''s sync has not created it)', migration.cell(cells, 'investor')
    from i_in where iid is null;

  update investors v set
    cold     = v.cold or coalesce(migration.yes(migration.cell(i.cells, 'cold')), false),
    why_line = coalesce(v.why_line, migration.cell(i.cells, 'why_line'))
    from i_in i where i.iid = v.id;

  -- One contact per address. Names pair up with addresses when the counts match.
  insert into investor_contacts (investor_id, name, email, cc_emails, is_primary, status)
  select i.iid,
         case when cardinality(i.names) = cardinality(i.emails) then i.names[e.o]
              when cardinality(i.names) = 1 and e.o = 1 then i.names[1] end,
         e.addr, case when e.o = 1 then i.cc else '{}' end, e.o = 1,
         case when migration.cell(i.cells, 'do_not_contact') is not null then 'do_not_contact' else 'active' end
    from i_in i, unnest(i.emails) with ordinality e(addr, o)
   where i.iid is not null
  on conflict (lower(email)) do nothing;

  insert into migration.issues (snapshot_id, tab, sheet_row, severity, rule, detail, value)
  select p_snapshot, 'INVESTORS', i.sheet_row, 'warning', 'email_on_another_investor',
         'This address is already a contact of a different investor; not added here', e.addr
    from i_in i, unnest(i.emails) e(addr)
    join investor_contacts c on lower(c.email) = e.addr
   where i.iid is not null and c.investor_id <> i.iid;
  insert into migration.issues (snapshot_id, tab, sheet_row, severity, rule, detail, value)
  select p_snapshot, 'INVESTORS', sheet_row, 'warning', 'no_valid_email',
         'No readable email address on this investor', migration.cell(cells, 'email')
    from i_in where iid is not null and cardinality(emails) = 0;

  insert into migration.id_map
  select distinct on (1, 2) 'INVESTORS', migration.norm(migration.cell(cells, 'investor')), 'investors', iid, p_snapshot
    from i_in where iid is not null order by 1, 2, sheet_row
  on conflict (tab, legacy_key) do update set new_id = excluded.new_id, snapshot_id = excluded.snapshot_id;

  insert into migration.row_outcomes
  select p_snapshot, 'INVESTORS', sheet_row,
         case when iid is null then 'quarantined'
              when sheet_row = min(sheet_row) over (partition by iid) then 'loaded' else 'merged' end,
         case when iid is null then null else 'investor ' || iid end
    from i_in;
  insert into migration.issues (snapshot_id, tab, sheet_row, severity, rule, detail, value)
  select p_snapshot, 'INVESTORS', o.sheet_row, 'warning', 'investor_listed_twice',
         'The same investor name appears on an earlier row; its contacts were added to that investor',
         migration.cell(r.cells, 'investor')
    from migration.row_outcomes o join staging.raw_rows r using (snapshot_id, tab, sheet_row)
   where o.snapshot_id = p_snapshot and o.tab = 'INVESTORS' and o.outcome = 'merged';
  step := 'investors'; detail := format('%s rows, %s matched, %s contacts in total', (select count(*) from i_in),
    (select count(*) from i_in where iid is not null), (select count(*) from investor_contacts)); return next;

  -- ===== 4. Investor theses (INVESTOR_CRITERIA) =====
  create temp table c_in on commit drop as
  select sheet_row, cells,
         migration.investor_id(migration.cell(cells, 'investor')) as iid,
         migration.to_cr(migration.cell(cells, 'cheque_min_cr')) as chq_min,
         migration.to_cr(migration.cell(cells, 'cheque_max_cr')) as chq_max,
         upper(migration.cell(cells, 'confidence')) as conf
    from staging.raw_rows where snapshot_id = p_snapshot and tab = 'INVESTOR_CRITERIA';

  insert into migration.issues (snapshot_id, tab, sheet_row, severity, rule, detail, value)
  select p_snapshot, 'INVESTOR_CRITERIA', sheet_row, 'quarantine', 'investor_not_in_database',
         'Thesis for an investor the database does not have', migration.cell(cells, 'investor')
    from c_in where iid is null;
  insert into migration.issues (snapshot_id, tab, sheet_row, severity, rule, detail, value)
  select p_snapshot, 'INVESTOR_CRITERIA', sheet_row, 'warning', 'cheque_range_reversed',
         'Minimum cheque is above the maximum; maximum left blank', concat(chq_min, ' > ', chq_max)
    from c_in where iid is not null and chq_min > chq_max;
  insert into migration.issues (snapshot_id, tab, sheet_row, severity, rule, detail, value)
  select p_snapshot, 'INVESTOR_CRITERIA', sheet_row, 'warning', 'confidence_unknown',
         'Confidence is not LOW, MEDIUM or HIGH; left blank', conf
    from c_in where iid is not null and conf is not null and conf not in ('LOW','MED','MEDIUM','HIGH');

  with src as (
    select distinct on (iid) iid, sheet_row, cells, chq_min,
           case when chq_max < chq_min then null else chq_max end as chq_max,
           case conf when 'MED' then 'MEDIUM' when 'LOW' then 'LOW' when 'MEDIUM' then 'MEDIUM'
                     when 'HIGH' then 'HIGH' end as conf
      from c_in where iid is not null order by iid, sheet_row
  ), v as (
    select iid,
           migration.cell(cells, 'sector_mode') as sector_mode,
           array(select upper(x) from unnest(migration.split_list(migration.cell(cells, 'sectors_in'))) x) as sectors_in,
           array(select upper(x) from unnest(migration.split_list(migration.cell(cells, 'sectors_excluded'))) x) as sectors_excluded,
           array(select upper(x) from unnest(migration.split_list(migration.cell(cells, 'models_in'))) x) as models_in,
           array(select upper(x) from unnest(migration.split_list(migration.cell(cells, 'models_excluded'))) x) as models_excluded,
           migration.cell(cells, 'stage_min') as stage_min, migration.cell(cells, 'stage_max') as stage_max,
           chq_min, chq_max,
           migration.to_cr(migration.cell(cells, 'lead_max_cr')) as lead_max,
           migration.to_cr(migration.cell(cells, 'round_max_cr')) as round_max,
           migration.to_cr(migration.cell(cells, 'arr_min_cr')) as arr_min,
           migration.yes(migration.cell(cells, 'arr_min_strict')) as arr_strict,
           migration.yes(migration.cell(cells, 'revenue_required')) as rev_req,
           migration.yes(migration.cell(cells, 'women_only')) as women,
           migration.yes(migration.cell(cells, 'excludes_jain_sensitive')) as jain,
           migration.cell(cells, 'geography_scope') as geo,
           migration.cell(cells, 'thesis_summary') as summary,
           migration.cell(cells, 'evidence') as evidence,
           migration.cell(cells, 'sources') as sources,
           conf,
           migration.cell(cells, 'conflicts') as conflicts,
           migration.cell(cells, 'status') as status,
           migration.cell(cells, 'confirmed') as confirmed,
           migration.cell(cells, 'review_reason') as review_reason,
           migration.cell(cells, 'reviewer_decision') as rdec,
           migration.cell(cells, 'reviewer_notes') as rnotes,
           jsonb_strip_nulls(jsonb_build_object(
             'cheque_min_cr', migration.cell(cells, 'cheque_min_cr'), 'cheque_max_cr', migration.cell(cells, 'cheque_max_cr'),
             'lead_max_cr', migration.cell(cells, 'lead_max_cr'), 'round_max_cr', migration.cell(cells, 'round_max_cr'),
             'arr_min_cr', migration.cell(cells, 'arr_min_cr'))) as orig,
           md5(cells::text) as h
      from src
  )
  insert into investor_criteria as ic (investor_id, sector_mode, sectors_in, sectors_excluded, models_in,
    models_excluded, stage_min, stage_max, cheque_min_cr, cheque_max_cr, lead_max_cr, round_max_cr, arr_min_cr,
    arr_min_strict, revenue_required, original_amounts, women_only, excludes_jain_sensitive, geography_scope,
    thesis_summary, evidence, sources, confidence, conflicts, status, confirmed, review_reason,
    reviewer_decision, reviewer_notes, source, import_hash)
  select iid, sector_mode, sectors_in, sectors_excluded, models_in, models_excluded, stage_min, stage_max,
         chq_min, chq_max, lead_max, round_max, arr_min, arr_strict, rev_req, orig, women, jain, geo, summary, evidence,
         sources, conf, conflicts, status, confirmed, review_reason, rdec, rnotes, 'import', h
    from v
  on conflict (investor_id) do update set
    sector_mode = excluded.sector_mode, sectors_in = excluded.sectors_in, sectors_excluded = excluded.sectors_excluded,
    models_in = excluded.models_in, models_excluded = excluded.models_excluded, stage_min = excluded.stage_min,
    stage_max = excluded.stage_max, cheque_min_cr = excluded.cheque_min_cr, cheque_max_cr = excluded.cheque_max_cr,
    lead_max_cr = excluded.lead_max_cr, round_max_cr = excluded.round_max_cr, arr_min_cr = excluded.arr_min_cr,
    arr_min_strict = excluded.arr_min_strict, revenue_required = excluded.revenue_required,
    original_amounts = excluded.original_amounts, women_only = excluded.women_only,
    excludes_jain_sensitive = excluded.excludes_jain_sensitive, geography_scope = excluded.geography_scope,
    thesis_summary = excluded.thesis_summary, evidence = excluded.evidence, sources = excluded.sources,
    confidence = excluded.confidence, conflicts = excluded.conflicts, status = excluded.status,
    confirmed = excluded.confirmed, review_reason = excluded.review_reason,
    reviewer_decision = excluded.reviewer_decision, reviewer_notes = excluded.reviewer_notes,
    import_hash = excluded.import_hash, updated_at = now()
  where ic.source = 'import' and ic.import_hash is distinct from excluded.import_hash;

  insert into migration.issues (snapshot_id, tab, sheet_row, severity, rule, detail, value)
  select p_snapshot, 'INVESTOR_CRITERIA', c.sheet_row, 'warning', 'kept_portal_or_team_edit',
         'The database thesis was edited in the portal or by the team; the sheet row was not applied',
         migration.cell(c.cells, 'investor')
    from c_in c join investor_criteria ic on ic.investor_id = c.iid where ic.source <> 'import';

  insert into migration.row_outcomes
  select p_snapshot, 'INVESTOR_CRITERIA', c.sheet_row,
         case when c.iid is null then 'quarantined'
              when c.sheet_row = min(c.sheet_row) over (partition by c.iid) then 'loaded' else 'merged' end,
         case when c.iid is null then null else 'thesis of investor ' || c.iid end
    from c_in c;
  insert into migration.issues (snapshot_id, tab, sheet_row, severity, rule, detail, value)
  select p_snapshot, 'INVESTOR_CRITERIA', o.sheet_row, 'warning', 'second_thesis_row',
         'A second thesis row for the same investor; the first row was used', o.target
    from migration.row_outcomes o where o.snapshot_id = p_snapshot and o.tab = 'INVESTOR_CRITERIA' and o.outcome = 'merged';
  step := 'investor_criteria'; detail := format('%s theses', (select count(*) from investor_criteria)); return next;

  -- ===== 5. PIPELINE -> deals, deal_messages, deal_events =====
  create temp table p_in on commit drop as
  select sheet_row, cells,
         migration.cell(cells, 'deal_id')                         as code,
         migration.startup_id(migration.cell(cells, 'startup'))   as sid,
         migration.emails(migration.cell(cells, 'email'))         as emails,
         migration.cell(cells, 'deal_shared')                     as shared_raw,
         migration.cell(cells, 'investor_response')               as resp,
         migration.cell(cells, 'next_action')                     as next_action,
         migration.to_date(migration.cell(cells, 'date_shared'))  as d_shared,
         migration.to_date(migration.cell(cells, 'last_contact')) as d_last,
         null::bigint as iid, null::boolean as shared, null::text as resp_status, null::text as reply_kind,
         false as resp_matched, null::text as status, null::text as problem
    from staging.raw_rows where snapshot_id = p_snapshot and tab = 'PIPELINE';

  -- investor: by name, else by any of the row's addresses
  update p_in set iid = coalesce(
    migration.investor_id(migration.cell(cells, 'investor')),
    (select c.investor_id from investor_contacts c where lower(c.email) = any (p_in.emails) limit 1));

  -- shared: Yes/TRUE, or the 'WARM named | …' / 'COLD anonymised | …' variants
  update p_in set shared = case when shared_raw ~* '^(warm|cold)\M' then true else migration.yes(shared_raw) end;

  update p_in set (resp_status, reply_kind, resp_matched) = (
    select r.status, r.reply_kind, true from migration.response_rules r
     where p_in.resp ~* r.pattern order by r.priority limit 1)
   where resp is not null;
  update p_in set resp_matched = false where resp_matched is null;

  update p_in set problem = case
    when code is null then 'no_deal_id'
    when sid is null then 'startup_not_found'
    when iid is null then 'investor_not_found'
    when shared is null then 'deal_shared_value_unknown'
    when resp is not null and not resp_matched then 'investor_response_unmapped'
  end;
  update p_in p set problem = 'duplicate_deal_id' from (
    select sheet_row, row_number() over (partition by code order by sheet_row) rn from p_in where code is not null
  ) d where d.sheet_row = p.sheet_row and d.rn > 1 and p.problem is null;

  insert into migration.issues (snapshot_id, tab, sheet_row, severity, rule, detail, value)
  select p_snapshot, 'PIPELINE', sheet_row, 'quarantine', problem,
         case problem
           when 'no_deal_id' then 'Row has no deal_id'
           when 'startup_not_found' then 'Startup name matches no startup or alias'
           when 'investor_not_found' then 'Investor matches no investor by name or email address'
           when 'deal_shared_value_unknown' then 'deal_shared is not a recognised Yes/No value'
           when 'investor_response_unmapped' then 'investor_response matches no response rule'
           when 'duplicate_deal_id' then 'Another row already uses this deal_id' end,
         case problem
           when 'startup_not_found' then migration.cell(cells, 'startup')
           when 'investor_not_found' then migration.cell(cells, 'investor')
           when 'deal_shared_value_unknown' then shared_raw
           when 'investor_response_unmapped' then left(resp, 120)
           else code end
    from p_in where problem is not null;

  update p_in set status = case
      when resp_status in ('passed','bounced') then resp_status
      when migration.yes(migration.cell(cells, 'meeting_scheduled'))
        or coalesce(migration.to_cr(migration.cell(cells, 'meetings_held')), 0) > 0
        or migration.cell(cells, 'meetings_held') ~* '^yes' then 'meeting'
      when resp_status is not null then resp_status
      when next_action ~* '^\s*(closed\s*-\s*passed|passed)' then 'passed'
      when shared then 'active'
      when next_action ~* '^\s*dropped' then 'closed'
      when next_action ~* '^\s*hold' then 'deferred'
      else 'planned' end
   where problem is null;

  -- One deal per startup x investor: duplicates merge into the most advanced row, then the latest.
  create temp table p_ok on commit drop as
  select p.*,
         first_value(code) over w as keep_code,
         row_number() over w as rn
    from p_in p where problem is null
  window w as (partition by sid, iid order by
    array_position(array['meeting','interested','replied','passed','bounced','active','deferred','planned','closed'], status),
    d_last desc nulls last, sheet_row);

  -- On a re-run the winner of a merged pair can change (e.g. a newly recognised reply). The deal
  -- already loaded for that startup x investor takes the new winner's code, so it is updated in
  -- place instead of a second deal being created.
  update deals d set deal_code = k.code
    from p_ok k
   where k.rn = 1 and d.startup_id = k.sid and d.investor_id = k.iid and d.deal_code <> k.code
     and d.deal_code in (select code from p_in)
     and not exists (select 1 from deals x where x.deal_code = k.code);

  with src as (
    select k.*, migration.cell(cells, 'channel') as ch, md5(cells::text) as h from p_ok k where rn = 1
  )
  insert into deals as d (deal_code, startup_id, investor_id, contact_id, owner_id, match_type, channel,
    thread_id, status, current_stage, response_kind, response_text, pass_reason, committed_cr, original_amounts,
    is_paused, pause_reason, next_action, next_due, notes, first_shared_at, last_contact_at, import_hash)
  select code, sid, iid,
         (select c.id from investor_contacts c where lower(c.email) = emails[1] and c.investor_id = iid),
         migration.team_id(migration.cell(cells, 'owner')),
         migration.cell(cells, 'match_type'),
         case when ch is null then case when shared then 'email' end
              when ch ~* 'email' then 'email' when ch ~* 'linkedin' then 'linkedin'
              when ch ~* 'intro' then 'intro' else 'other' end,
         migration.cell(cells, 'thread_id'),
         status, migration.cell(cells, 'current_stage'), reply_kind, resp,
         migration.cell(cells, 'pass_reason'),
         migration.to_cr(migration.cell(cells, 'committed_cr')),
         jsonb_strip_nulls(jsonb_build_object('committed_cr', migration.cell(cells, 'committed_cr'),
                                              'channel', ch, 'deal_status', migration.cell(cells, 'deal_status'))),
         coalesce(migration.yes(migration.cell(cells, 'pause')), false),
         case when coalesce(migration.yes(migration.cell(cells, 'pause')), false)
              then coalesce(case when next_action ~* '^\s*(paused|hold|dropped)' then next_action end, 'paused in the sheet') end,
         next_action, migration.to_date(migration.cell(cells, 'next_due')),
         migration.cell(cells, 'notes'),
         migration.ist(d_shared), migration.ist(coalesce(d_last, d_shared)), h
    from src
  on conflict (deal_code) do update set
    startup_id = excluded.startup_id, investor_id = excluded.investor_id, contact_id = excluded.contact_id,
    owner_id = excluded.owner_id, match_type = excluded.match_type, channel = excluded.channel,
    thread_id = excluded.thread_id, status = excluded.status, current_stage = excluded.current_stage,
    response_kind = excluded.response_kind, response_text = excluded.response_text,
    pass_reason = excluded.pass_reason, committed_cr = excluded.committed_cr,
    original_amounts = excluded.original_amounts, is_paused = excluded.is_paused,
    pause_reason = excluded.pause_reason, next_action = excluded.next_action, next_due = excluded.next_due,
    notes = excluded.notes, first_shared_at = excluded.first_shared_at,
    last_contact_at = excluded.last_contact_at, import_hash = excluded.import_hash, updated_at = now()
  where d.import_hash is distinct from excluded.import_hash;

  insert into migration.id_map
  select distinct on (k.code) 'PIPELINE', k.code, 'deals', d.id, p_snapshot
    from p_ok k join deals d on d.deal_code = k.keep_code order by k.code, k.sheet_row
  on conflict (tab, legacy_key) do update set new_id = excluded.new_id, snapshot_id = excluded.snapshot_id;

  -- Emails that went out: the first share and each follow-up marked done.
  create temp table p_msg on commit drop as
  select k.code, d.id as deal_id, s.step, s.done, s.d, k.cells
    from p_ok k join deals d on d.deal_code = k.keep_code
    cross join lateral (values
      ('initial', k.shared::text,                    k.d_shared),
      ('fu1', migration.cell(k.cells, 'fu1_done'), migration.to_date(migration.cell(k.cells, 'fu1_date'))),
      ('fu2', migration.cell(k.cells, 'fu2_done'), migration.to_date(migration.cell(k.cells, 'fu2_date'))),
      ('fu3', migration.cell(k.cells, 'fu3_done'), migration.to_date(migration.cell(k.cells, 'fu3_date')))
    ) s(step, done, d)
   where (s.step = 'initial' and k.shared)
      or (s.step <> 'initial' and (migration.yes(s.done) or (s.done is not null and migration.yes(s.done) is null and s.d is not null)));

  insert into deal_messages (deal_id, step, status, idempotency_key, sent_at, message_id, thread_id)
  select deal_id, step, 'sent', code || ':' || step, migration.ist(d),
         case when step = 'initial' then migration.cell(cells, 'message_id') end,
         migration.cell(cells, 'thread_id')
    from p_msg
  on conflict (idempotency_key) do nothing;

  insert into migration.issues (snapshot_id, tab, sheet_row, severity, rule, detail, value)
  select p_snapshot, 'PIPELINE', k.sheet_row, 'warning', 'shared_without_date',
         'Marked shared but date_shared is blank; counted as shared with no date', k.code
    from p_ok k where k.shared and k.d_shared is null;
  insert into migration.issues (snapshot_id, tab, sheet_row, severity, rule, detail, value)
  select p_snapshot, 'PIPELINE', k.sheet_row, 'warning', 'owner_unknown',
         'Owner spelling is not a team member or a known alias; owner left blank', migration.cell(k.cells, 'owner')
    from p_ok k where k.rn = 1 and migration.cell(k.cells, 'owner') is not null
     and migration.team_id(migration.cell(k.cells, 'owner')) is null;

  -- History on the timeline. Each event carries a key so a re-run adds nothing twice.
  insert into deal_events (deal_id, at, kind, actor, visible_to_founder, payload)
  select e.deal_id, coalesce(e.at, taken), e.kind, 'sheet-loader',
         e.kind in ('shared','reply','interested','passed','meeting_booked','meeting_held'),
         e.payload || jsonb_build_object('legacy_key', e.lkey, 'source', 'sheet')
                   || case when e.at is null then '{"date_unknown": true}'::jsonb else '{}'::jsonb end
    from (
      select m.deal_id, migration.ist(coalesce(m.d, k.d_shared, k.d_last)) as at,
             case m.step when 'initial' then 'shared' else 'followup_sent' end as kind,
             jsonb_build_object('step', m.step) as payload, m.code || ':' || m.step as lkey
        from p_msg m join p_ok k on k.code = m.code
      union all
      select d.id, migration.ist(coalesce(k.d_last, k.d_shared)), 'reply',
             jsonb_build_object('reply_kind', k.reply_kind, 'text', k.resp), k.code || ':reply'
        from p_ok k join deals d on d.deal_code = k.keep_code where k.resp is not null
      union all
      select d.id, migration.ist(coalesce(k.d_last, k.d_shared)), k.status,
             jsonb_strip_nulls(jsonb_build_object('pass_reason', migration.cell(k.cells, 'pass_reason'))), k.code || ':' || k.status
        from p_ok k join deals d on d.deal_code = k.keep_code where k.status in ('passed','bounced','interested')
      union all
      select d.id, migration.ist(coalesce(migration.to_date(migration.cell(k.cells, 'meeting_date')), k.d_last, k.d_shared)),
             'meeting_booked', '{}'::jsonb, k.code || ':meeting_booked'
        from p_ok k join deals d on d.deal_code = k.keep_code
       where migration.yes(migration.cell(k.cells, 'meeting_scheduled'))
      union all
      select d.id, migration.ist(coalesce(k.d_last, k.d_shared)), 'note',
             jsonb_build_object('legacy', jsonb_strip_nulls(jsonb_build_object(
               'deal_status', migration.cell(k.cells, 'deal_status'), 'next_action', k.next_action,
               'meeting_outcome', migration.cell(k.cells, 'meeting_outcome'),
               'investor_said', migration.cell(k.cells, 'investor_said'),
               'merged_into', case when k.rn > 1 then k.keep_code end))),
             k.code || ':legacy'
        from p_ok k join deals d on d.deal_code = k.keep_code
       where coalesce(migration.cell(k.cells, 'deal_status'), migration.cell(k.cells, 'meeting_outcome'),
                      migration.cell(k.cells, 'investor_said')) is not null or k.rn > 1
    ) e
  on conflict ((payload ->> 'legacy_key')) where payload ? 'legacy_key' do nothing;

  insert into migration.row_outcomes
  select p_snapshot, 'PIPELINE', sheet_row, 'quarantined', problem from p_in where problem is not null
  union all
  select p_snapshot, 'PIPELINE', sheet_row, case when rn = 1 then 'loaded' else 'merged' end,
         case when rn = 1 then 'deal ' || code else 'merged into ' || keep_code end
    from p_ok;
  insert into migration.issues (snapshot_id, tab, sheet_row, severity, rule, detail, value)
  select p_snapshot, 'PIPELINE', sheet_row, 'warning', 'duplicate_pair_merged',
         'Same startup and investor as another row; merged into the more advanced one', code || ' -> ' || keep_code
    from p_ok where rn > 1;

  step := 'pipeline'; detail := format('%s rows: %s deals, %s merged, %s quarantined; %s emails, %s events',
    (select count(*) from p_in), (select count(*) from p_ok where rn = 1), (select count(*) from p_ok where rn > 1),
    (select count(*) from p_in where problem is not null), (select count(*) from deal_messages),
    (select count(*) from deal_events)); return next;

  -- ===== 6. Tabs not loaded yet in this version: every row is still accounted for =====
  insert into migration.row_outcomes
  select p_snapshot, tab, sheet_row, 'excluded', 'tab not loaded by this loader version yet'
    from staging.raw_rows
   where snapshot_id = p_snapshot and tab not in ('CONFIG','STARTUPS','INVESTORS','INVESTOR_CRITERIA','PIPELINE');

  -- ===== 7. Checks (runbook Stage 5). One failure marks the run failed. =====
  insert into migration.checks (snapshot_id, name, passed, detail)
  select p_snapshot, 'every sheet row accounted for',
         bool_and(src = acc), string_agg(format('%s %s/%s', tab, acc, src), ', ' order by tab)
    from (select r.tab, count(*) src, count(o.sheet_row) acc
            from staging.raw_rows r
            left join migration.row_outcomes o on o.snapshot_id = r.snapshot_id and o.tab = r.tab and o.sheet_row = r.sheet_row
           where r.snapshot_id = p_snapshot group by r.tab) t;

  insert into migration.checks (snapshot_id, name, passed, detail)
  select p_snapshot, 'shared pairs match the sheet', a = b,
         format('sheet: %s startup x investor pairs shared (loaded rows); database: %s', a, b)
    from (select (select count(distinct (sid, iid)) from p_ok where shared) a,
                 (select count(distinct (d.startup_id, d.investor_id)) from deals d
                   where exists (select 1 from deal_messages m where m.deal_id = d.id and m.step = 'initial' and m.status = 'sent')
                     and d.deal_code in (select keep_code from p_ok)) b) x;

  insert into migration.checks (snapshot_id, name, passed, detail)
  select p_snapshot, 'replies match the sheet', a = b, format('sheet: %s pairs with a reply; database: %s', a, b)
    from (select (select count(distinct (sid, iid)) from p_ok where resp is not null and coalesce(reply_kind, '') not in ('out_of_office','bounce')) a,
                 (select count(distinct (d.startup_id, d.investor_id)) from deals d
                   where d.deal_code in (select keep_code from p_ok)
                     and exists (select 1 from deal_events e where e.deal_id = d.id and event_is_reply(e.kind, e.payload))) b) x;

  insert into migration.checks (snapshot_id, name, passed, detail)
  select p_snapshot, 'PIPELINE quarantine under 3%', q * 100.0 / nullif(t, 0) < 3,
         format('%s of %s rows (%s%%)', q, t, round(q * 100.0 / nullif(t, 0), 1))
    from (select count(*) filter (where problem is not null) q, count(*) t from p_in) x;

  insert into migration.checks (snapshot_id, name, passed, detail)
  select p_snapshot, 'no startup or reference sheet tab quarantined', count(*) = 0,
         coalesce(string_agg(distinct tab || ':' || rule, ', '), 'none')
    from migration.issues where snapshot_id = p_snapshot and severity = 'quarantine' and tab in ('STARTUPS','CONFIG');

  for chk in select name, passed, detail from migration.checks where snapshot_id = p_snapshot order by checked_at, name loop
    step := case when chk.passed then 'check ok' else 'check FAILED' end; detail := chk.name || ': ' || chk.detail; return next;
  end loop;
end $$;
