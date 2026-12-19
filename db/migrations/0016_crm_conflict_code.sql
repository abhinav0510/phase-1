-- A save refused because someone else saved first must fail at once. crm_conflict (0009) raised it as
-- 40001, "serialization failure", which the API layer (PostgREST) treats as temporary: it ran the same
-- save again and again until the gateway gave up after a minute (504), so the person never saw who
-- changed the record. Same message, with the code the other refusals use.

create or replace function public.crm_conflict(tbl text, row_key text) returns void
  language plpgsql
  set search_path = public
as $$
declare who text; at timestamptz;
begin
  select coalesce(tm.display_name, a.changed_by), a.changed_at into who, at
    from audit_log a
    left join team_members tm on a.changed_by = 'user:' || tm.user_id::text
   where a.table_name = tbl and a.row_id = row_key
   order by a.changed_at desc limit 1;
  raise exception 'conflict: changed by % at %; reload and try again',
    coalesce(who, 'someone else'), coalesce(to_char(at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI') || ' IST', 'just now')
    using errcode = 'P0001';
end $$;
