-- Made-up rows for the database checks in CI, on an empty database with 0001+ applied.
-- No real names or emails: the checks only need one team login, two founders of different
-- startups, and a few startups and investors to exist.

begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'team@example.test'),
  ('00000000-0000-4000-8000-000000000002', 'founder-one@example.test'),
  ('00000000-0000-4000-8000-000000000003', 'founder-two@example.test');

insert into public.startups (name) values ('Test Startup One'), ('Test Startup Two'), ('Test Startup Three');
insert into public.investors (name) values ('Test Fund One'), ('Test Fund Two');

insert into public.app_users (id, email, full_name, role, startup_id) values
  ('00000000-0000-4000-8000-000000000001', 'team@example.test',        'Test Team',        'owner',   null),
  ('00000000-0000-4000-8000-000000000002', 'founder-one@example.test', 'Test Founder One', 'founder',
     (select id from public.startups where name = 'Test Startup One')),
  ('00000000-0000-4000-8000-000000000003', 'founder-two@example.test', 'Test Founder Two', 'founder',
     (select id from public.startups where name = 'Test Startup Two'));

commit;
