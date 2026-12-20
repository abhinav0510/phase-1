-- Checks 0020: Fireflies notes find their meeting by the call's title, and "active" is stored as Yes or No. Rolls back.
\set ON_ERROR_STOP on
begin;
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: %', what; end if; end $$;
create function pg_temp.linked(id text) returns bigint language sql as $$ select meeting_id from meeting_conclusions where ff_id = id $$;

insert into startups (id, name) overriding system value values
  (880000101, 'Zzdemo Foods'), (880000102, 'Zzother Labs');
insert into meetings (id, startup_id, startup_name, investor_name, scheduled_at, held) overriding system value values
  (880000101, 880000101, null, 'Zzpeak Capital - DeepTech (Asha)', '2026-01-05 10:00+05:30', null),
  (880000102, 880000102, null, 'Zzorbit',                          '2026-01-05 10:00+05:30', null),
  (880000103, null,      null, 'Info Zzedge Ventures',             '2026-01-06 10:00+05:30', null),
  (880000104, null,      null, 'Zzcapital-A',                      '2026-01-07 10:00+05:30', null),
  (880000105, 880000101, null, 'Zzpeak Capital',                   '2026-01-08 10:00+05:30', null),
  (880000106, 880000101, null, 'Zzpeak Capital',                   '2026-01-09 10:00+05:30', false);
insert into meeting_conclusions (ff_id, meeting_date, title, overview) values
  ('zz-both',     '2026-01-05 10:30+05:30', 'Zzpeak Capital x Zzdemo Foods | Intro Call', 'n'),
  ('zz-founder',  '2026-01-05 10:00+05:30', 'Asha (ZZ Demo-Foods) and Sidana Ventures', 'n'),
  ('zz-wrong',    '2026-01-05 10:00+05:30', 'Zzorbit <> Somebody Else and Sidana Ventures', 'n'),
  ('zz-spaces',   '2026-01-06 10:00+05:30', 'Asha (InfoZzedge Ventures) and Sidana Ventures', 'n'),
  ('zz-partword', '2026-01-07 10:00+05:30', 'Growth Zzcapital and Sidana Ventures', 'n'),
  ('zz-internal', '2026-01-08 10:00+05:30', 'Zzdemo Foods (Internal SV Meeting)', 'n'),
  ('zz-late',     '2026-01-08 10:30+05:30', 'Zzdemo Foods and Sidana Ventures', 'n'),
  ('zz-cancel',   '2026-01-09 10:00+05:30', 'Zzdemo Foods <> Zzpeak Capital', 'n');
select link_meeting_conclusions();
select pg_temp.check(pg_temp.linked('zz-both') = 880000101, 'both names in the title, half an hour late');
select pg_temp.check(pg_temp.linked('zz-founder') = 880000101, 'the startup in the title at the same time');
select pg_temp.check(pg_temp.linked('zz-wrong') is null, 'a startup''s meeting never gets a call that does not name it');
select pg_temp.check(pg_temp.linked('zz-spaces') = 880000103, 'spaces in a name do not matter');
select pg_temp.check(pg_temp.linked('zz-partword') is null, 'part of a word is not a name');
select pg_temp.check(pg_temp.linked('zz-internal') is null, 'internal calls stay unlinked');
select pg_temp.check(pg_temp.linked('zz-late') is null, 'one name only counts within 15 minutes');
select pg_temp.check(pg_temp.linked('zz-cancel') is null, 'a cancelled meeting gets no notes');
select pg_temp.check(not title_names('Anyone and Sidana Ventures', 'Sidanaventures'), 'our own name never matches');

insert into sheet.tabs (name, headers) values ('STARTUPS', '{startup,active,owner}'), ('STARTUP_PROFILE', '{startup,active}')
  on conflict (name) do nothing;
insert into sheet.rows (tab, row_no, cells, raw) values
  ('STARTUPS', 990001, '{"startup":"Zzdemo Foods","active":"TRUE"}', '{"startup":"Zzdemo Foods","active":true}'),
  ('STARTUPS', 990002, '{"startup":"Zzother Labs","active":"No"}', '{"startup":"Zzother Labs","active":"No"}');
select pg_temp.check((select cells ->> 'active' = 'Yes' and raw -> 'active' = '"Yes"' from sheet.rows where tab = 'STARTUPS' and row_no = 990001), 'a ticked box is saved as Yes');
select sheet.put_row('STARTUPS', 990002, '{"active":true}', 'test');
select pg_temp.check((select cells ->> 'active' = 'Yes' from sheet.rows where tab = 'STARTUPS' and row_no = 990002), 'a workflow writing true saves Yes');
select sheet.put_row('STARTUPS', 990002, '{"active":false}', 'test');
select pg_temp.check((select cells ->> 'active' = 'No' from sheet.rows where tab = 'STARTUPS' and row_no = 990002), 'false saves No');
alter table sheet.rows disable trigger active_yes_no;
update sheet.rows set cells = cells || '{"active":"TRUE"}' where tab = 'STARTUPS' and row_no = 990002;
alter table sheet.rows enable trigger active_yes_no;
select sheet.put_row('STARTUPS', 990002, '{"owner":"Someone"}', 'test');
select pg_temp.check((select cells ->> 'active' = 'TRUE' from sheet.rows where tab = 'STARTUPS' and row_no = 990002), 'another cell''s save leaves an old TRUE as it is');
rollback;
