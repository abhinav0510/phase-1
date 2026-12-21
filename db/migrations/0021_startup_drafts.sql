-- 0021 Drafts of a new startup (decided 21 Dec 2026).
--
-- Adding a startup in the CRM takes four steps. Anyone filling it in can now save what they have
-- as a draft at any point, and anyone on the team with the startups.onboard permission can open
-- the draft later and finish it. A draft is only a saved form: nothing in it reaches the workflows,
-- the sheet copy or the founder until "Create startup" runs crm_onboard_startup as before.
--
-- Two people may open the same draft. Each save carries the version it started from; a save over
-- someone else's newer save is refused with who saved and when (like the other CRM edits).

set local search_path = public;

create table public.startup_drafts (
  id          bigint generated always as identity primary key,
  -- The form as typed, only the form's own fields (see crm_draft_clean).
  data        jsonb       not null default '{}',
  -- The step the person was on, so the draft opens where they left it.
  step        smallint    not null default 0 check (step between 0 and 3),
  version     int         not null default 1,
  created_by  uuid        not null,
  updated_by  uuid        not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  -- Set once: the startup was created from it, or someone discarded it.
  finished_at timestamptz,
  startup_id  bigint references public.startups (id) on delete set null,
  discarded_at timestamptz,
  constraint startup_drafts_one_end check (finished_at is null or discarded_at is null)
);
create index startup_drafts_open on public.startup_drafts (updated_at desc) where finished_at is null and discarded_at is null;
alter table public.startup_drafts enable row level security;
revoke all on public.startup_drafts from public, anon, authenticated;
grant select on public.startup_drafts to service_role;

-- Keep only the form's fields, as text (sector codes as a list of text), each one short.
create function public.crm_draft_clean(p jsonb) returns jsonb
  language plpgsql immutable
  set search_path = public
as $$
declare
  k text;
  out_ jsonb := '{}';
  fields text[] := array['name','sector','stage','owner_id','founder_name','founder_email','founder_phone','location',
                         'raise_cr','arr_cr','revenue','desk','send_day','mailbox','deck_link','business_model','stage_code','geography'];
begin
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'invalid: the draft is empty'; end if;
  foreach k in array fields loop
    if p ? k and jsonb_typeof(p -> k) in ('string', 'number') then
      out_ := out_ || jsonb_build_object(k, left(p ->> k, 500));
    end if;
  end loop;
  if jsonb_typeof(p -> 'sector_codes') = 'array' then
    out_ := out_ || jsonb_build_object('sector_codes',
      coalesce((select jsonb_agg(left(e #>> '{}', 60)) from jsonb_array_elements(p -> 'sector_codes') with ordinality x(e, n)
                 where jsonb_typeof(e) = 'string' and n <= 20), '[]'));
  end if;
  return out_;
end $$;

-- "Someone else saved this draft first": who and when.
create function public.crm_draft_conflict(d startup_drafts) returns void
  language plpgsql
  set search_path = public
as $$
declare who text := (select display_name from team_members where user_id = d.updated_by limit 1);
begin
  if d.finished_at is not null then
    raise exception 'invalid: this draft was already used to create the startup; find it in the startups list' using errcode = 'P0001';
  end if;
  if d.discarded_at is not null then
    raise exception 'invalid: % discarded this draft at %', coalesce(who, 'someone else'),
      to_char(d.discarded_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI') || ' IST' using errcode = 'P0001';
  end if;
  raise exception 'conflict: % saved this draft at %; reload and try again',
    coalesce(who, 'someone else'), to_char(d.updated_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI') || ' IST'
    using errcode = 'P0001';
end $$;

-- Save a draft: a new one when p_id is null, else the one opened at p_version.
create function public.crm_save_startup_draft(uid uuid, p_id bigint, p_version int, p_data jsonb, p_step int)
  returns jsonb
  language plpgsql security definer
  set search_path = public
as $$
declare
  clean jsonb;
  d startup_drafts;
begin
  perform crm_edit_begin(uid, 'startups.onboard');
  clean := crm_draft_clean(p_data);
  if not exists (select 1 from jsonb_each(clean) e
                  where (jsonb_typeof(e.value) = 'string' and btrim(e.value #>> '{}') <> '' and e.key <> 'geography')
                     or (jsonb_typeof(e.value) = 'array' and jsonb_array_length(e.value) > 0)) then
    raise exception 'invalid: fill in at least one field before saving a draft';
  end if;
  if p_step is null or p_step not between 0 and 3 then p_step := 0; end if;

  if p_id is null then
    insert into startup_drafts (data, step, created_by, updated_by) values (clean, p_step, uid, uid) returning * into d;
  else
    select * into d from startup_drafts where id = p_id for update;
    if not found then raise exception 'not_found: this draft no longer exists'; end if;
    if d.finished_at is not null or d.discarded_at is not null or d.version <> p_version then
      perform crm_draft_conflict(d);
    end if;
    update startup_drafts
       set data = clean, step = p_step, version = version + 1, updated_by = uid, updated_at = now()
     where id = p_id returning * into d;
  end if;
  return jsonb_build_object('id', d.id, 'version', d.version, 'updated_at', d.updated_at);
end $$;

-- Discard a draft (kept in the table, hidden from the list).
create function public.crm_discard_startup_draft(uid uuid, p_id bigint, p_version int) returns void
  language plpgsql security definer
  set search_path = public
as $$
declare d startup_drafts;
begin
  perform crm_edit_begin(uid, 'startups.onboard');
  select * into d from startup_drafts where id = p_id for update;
  if not found then raise exception 'not_found: this draft no longer exists'; end if;
  if d.finished_at is not null or d.discarded_at is not null or d.version <> p_version then perform crm_draft_conflict(d); end if;
  update startup_drafts set discarded_at = now(), updated_by = uid, updated_at = now(), version = version + 1 where id = p_id;
end $$;

-- Mark a draft as used, once crm_onboard_startup has made the startup.
create function public.crm_finish_startup_draft(uid uuid, p_id bigint, p_startup bigint) returns void
  language plpgsql security definer
  set search_path = public
as $$
begin
  perform crm_edit_begin(uid, 'startups.onboard');
  update startup_drafts
     set finished_at = now(), startup_id = p_startup, updated_by = uid, updated_at = now(), version = version + 1
   where id = p_id and finished_at is null and discarded_at is null;
end $$;

revoke all on function public.crm_draft_clean(jsonb) from public, anon, authenticated;
revoke all on function public.crm_draft_conflict(startup_drafts) from public, anon, authenticated;
revoke all on function public.crm_save_startup_draft(uuid, bigint, int, jsonb, int) from public, anon, authenticated;
revoke all on function public.crm_discard_startup_draft(uuid, bigint, int) from public, anon, authenticated;
revoke all on function public.crm_finish_startup_draft(uuid, bigint, bigint) from public, anon, authenticated;
grant execute on function public.crm_save_startup_draft(uuid, bigint, int, jsonb, int) to service_role;
grant execute on function public.crm_discard_startup_draft(uuid, bigint, int) to service_role;
grant execute on function public.crm_finish_startup_draft(uuid, bigint, bigint) to service_role;
