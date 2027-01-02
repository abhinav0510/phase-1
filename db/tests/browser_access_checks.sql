-- Checks 0029: browsers (anon, authenticated) have no rights in the public schema, and the server's
-- key keeps its own. Runs after every migration, so it also catches a later migration that adds a
-- function without revoking it. Everything is rolled back.
\set ON_ERROR_STOP on
begin;
create function pg_temp.check(ok boolean, what text, detail text default null) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'FAILED: %: %', what, detail; end if;
  raise notice 'ok: %', what;
end $$;

create temp view open_to_browsers as
  select r.role, 'table or view ' || c.relname as what
    from pg_class c cross join (values ('anon'), ('authenticated')) r(role)
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','v','m','p','f')
     and (has_table_privilege(r.role, c.oid, 'select,insert,update,delete,truncate,references,trigger')
          or has_any_column_privilege(r.role, c.oid, 'select,insert,update,references'))
  union all
  select r.role, 'sequence ' || c.relname
    from pg_class c cross join (values ('anon'), ('authenticated')) r(role)
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'S'
     and has_sequence_privilege(r.role, c.oid, 'usage,select,update')
  union all
  select r.role, 'function ' || p.oid::regprocedure
    from pg_proc p cross join (values ('anon'), ('authenticated')) r(role)
   where p.pronamespace = 'public'::regnamespace and has_function_privilege(r.role, p.oid, 'execute');

select pg_temp.check((select count(*) = 0 from open_to_browsers), 'browsers can use nothing in public',
  (select string_agg(role || ' can use ' || what, '; ') from (select * from open_to_browsers order by 2, 1 limit 20) x));

select pg_temp.check((select bool_and(coalesce('security_invoker=true' = any (reloptions), false)) from pg_class
                       where relnamespace = 'public'::regnamespace and relkind = 'v'),
  'every view obeys the rights of whoever asks',
  (select string_agg(relname, ', ') from pg_class
    where relnamespace = 'public'::regnamespace and relkind = 'v'
      and not coalesce('security_invoker=true' = any (reloptions), false)));

-- The server's key still reads every table and view.
set local role service_role;
do $$
declare t text;
begin
  for t in select relname from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r','v') loop
    execute format('select 1 from public.%I limit 1', t);
  end loop;
  raise notice 'ok: the service role reads every table and view';
end $$;
reset role;

-- A new table starts closed to browsers and open to the server.
create table public.zz_browser_access_check (id bigserial primary key);
select pg_temp.check((select count(*) = 0 from open_to_browsers), 'a new table starts closed to browsers',
  (select string_agg(role || ' can use ' || what, '; ') from open_to_browsers));
select pg_temp.check(has_table_privilege('service_role', 'public.zz_browser_access_check', 'select')
                     and has_table_privilege('service_role', 'public.zz_browser_access_check', 'insert'),
  'and open to the service role');

-- The check notices a function that was left open.
create function public.zz_browser_access_check() returns int language sql as 'select 1';
select pg_temp.check((select count(*) = 2 from open_to_browsers), 'a function left open is noticed');

select 'Browser access checks passed' as result;
rollback;
