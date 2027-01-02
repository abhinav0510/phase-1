-- 0029: browsers have no rights in the database; only the server's key does.
--
-- The app and the n8n workflows use the service role. Browsers use the public key (anon) and a
-- signed-in session (authenticated) for sign-in and passwords only, which the auth service
-- handles. So neither role needs any table, view, sequence or function here. The row level
-- security policies stay as a second line of defence.
--
-- New tables and sequences start closed too. New functions do not: Postgres lets everyone run a
-- new function, so a migration that adds one must revoke it (see db/README.md).
-- db/tests/browser_access_checks.sql fails when one is missed.

set local lock_timeout = '3s';

-- 1. Views obey the rights of whoever is asking, not of their owner.
do $$
declare v text;
begin
  for v in select relname from pg_class
           where relnamespace = 'public'::regnamespace and relkind = 'v'
  loop
    execute format('alter view public.%I set (security_invoker = true)', v);
  end loop;
end $$;

-- 2. The public key (anon) and logged-in browsers (authenticated) lose every right.
revoke all     on all tables    in schema public from anon, authenticated;
revoke all     on all sequences in schema public from anon, authenticated;
revoke execute on all routines  in schema public from public, anon, authenticated;

-- 3. New tables and sequences start closed too.
alter default privileges for role postgres, supabase_admin in schema public
  revoke all on tables from anon, authenticated;
alter default privileges for role postgres, supabase_admin in schema public
  revoke all on sequences from anon, authenticated;
alter default privileges for role postgres, supabase_admin in schema public
  revoke execute on routines from anon, authenticated;

-- 4. Check before saving. Any problem cancels the whole migration.
do $$
declare still_open int; app_lost int;
begin
  select (select count(*) from pg_class c, unnest(array['anon','authenticated']) r
           where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','v','m','p')
             and has_table_privilege(r, c.oid, 'select,insert,update,delete,truncate'))
       + (select count(*) from pg_class c, unnest(array['anon','authenticated']) r
           where c.relnamespace = 'public'::regnamespace and c.relkind = 'S'
             and has_sequence_privilege(r, c.oid, 'usage,select,update'))
       + (select count(*) from pg_proc p, unnest(array['anon','authenticated']) r
           where p.pronamespace = 'public'::regnamespace
             and has_function_privilege(r, p.oid, 'execute'))
    into still_open;

  select (select count(*) from pg_class c, unnest(array['select','insert','update','delete']) p
           where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','v')
             and not has_table_privilege('service_role', c.oid, p))
       + (select count(*) from pg_proc p
           where p.pronamespace = 'public'::regnamespace
             and p.proname <> 'crm_set_deck_link'   -- internal helper, closed on purpose
             and not has_function_privilege('service_role', p.oid, 'execute'))
    into app_lost;

  if still_open > 0 or app_lost > 0 then
    raise exception 'Cancelled: % rights still open, % app rights missing', still_open, app_lost;
  end if;
end $$;
