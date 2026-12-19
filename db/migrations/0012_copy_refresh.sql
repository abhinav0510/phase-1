-- 0012 Refreshing the CRM tables from the sheet copy (FINAL-SHIFT-DESIGN.md §4).
--
-- db/loader/refresh-from-copy.sh runs every 15 minutes after the shift: it snapshots the copy
-- (sheet_take_snapshot) and runs the same loader as the nightly refresh. Off until the shift day.

set local search_path = public;

insert into public.app_config (key, value, description) values
  ('copy_refresh', 'false', 'Refresh the CRM tables from the database copy of the sheet every 15 minutes (on from the shift day)')
on conflict (key) do nothing;

-- Snapshots of the copy are kept for a day (96 runs); older ones and their run records are removed.
create function public.sheet_prune_snapshots(keep int default 96) returns int
  language plpgsql security definer
  set search_path = public
as $$
declare n int;
begin
  delete from staging.snapshots
   where id like 'db-%'
     and id not in (select id from staging.snapshots where id like 'db-%' order by id desc limit keep);
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.sheet_prune_snapshots(int) from public, anon, authenticated;
grant execute on function public.sheet_prune_snapshots(int) to service_role;
