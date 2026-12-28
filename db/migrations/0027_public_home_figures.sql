-- 0027: live figures for the public home page.
--
-- Warm investors: active investors on the investors list (the database copy of its INVESTORS
-- tab) whose "cold" cell is blank, so the sender emails them by name. investors.cold only
-- records "Yes"; the sender also emails "New" investors anonymously, so the cell itself is read.
-- Investors not on the list are not counted.
-- Live startups: status live, not the demo account.
-- Counts only; read by the app with the service role and cached for ten minutes.

create or replace function public.public_home_figures()
  returns jsonb
  language sql stable security definer
  set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'warm_investors', (
      select count(*) from investors v
       where v.status = 'active' and not v.cold
         and exists (
           select 1 from sheet.rows r
            where r.tab = 'INVESTORS'
              and lower(btrim(r.cells ->> 'investor')) = lower(btrim(v.name)))
         and not exists (
           select 1 from sheet.rows r
            where r.tab = 'INVESTORS'
              and lower(btrim(r.cells ->> 'investor')) = lower(btrim(v.name))
              and nullif(btrim(r.cells ->> 'cold'), '') is not null)),
    'live_startups', (
      select count(*) from startups s
       where s.status = 'live'
         and not exists (select 1 from startup_contacts c where c.startup_id = s.id and c.source = 'demo-seed'))
  )
$$;

revoke all on function public.public_home_figures() from public, anon, authenticated;
grant execute on function public.public_home_figures() to service_role;
