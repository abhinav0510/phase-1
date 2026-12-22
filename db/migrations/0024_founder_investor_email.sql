-- 0024: founders can see the email Sidana sends investors about their startup.
--
-- The sender (WF2) builds each email from two places: the startup's row in the database copy of
-- the STARTUPS tab (subject parts, the write-ups and the deck link) and the TEMPLATES tab, whose
-- copy is public.email_templates. public.startup_pitch was meant to hold the write-ups but is never
-- filled, so this reads the STARTUPS copy itself, the same cells the sender reads.
--
-- Read-only. The app calls it with the signed-in founder's own startup id through the service role;
-- nobody else may run it.

create or replace function public.founder_investor_email(p_startup_id bigint) returns jsonb
  language plpgsql stable security definer
  set search_path = public, pg_temp
as $$
declare
  nm text;
  r int;
  c jsonb;
begin
  select name into nm from startups where id = p_startup_id;
  if nm is null or not sheet.loaded('STARTUPS') then return null; end if;
  select min(x) into r from sheet.rows_named('STARTUPS', 'startup', nm) as x;
  if r is null then return null; end if;
  select cells into c from sheet.rows where tab = 'STARTUPS' and row_no = r;

  return jsonb_build_object(
    'startup', (
      select coalesce(jsonb_object_agg(k, c -> k), '{}'::jsonb)
        from unnest(array['startup', 'sector', 'raise_inr_cr', 'deck_link', 'memo_html',
                          'brief_html', 'brief_noraise_html', 'blind_subject', 'blind_subject_noraise',
                          'blind_hook', 'blind_short', 'blind_html', 'blind_noraise_html']) as k
       where c ? k),
    'templates', (
      select coalesce(jsonb_object_agg(t.key, jsonb_build_object('subject', t.subject, 'body', t.body_html)), '{}'::jsonb)
        from email_templates t
       where t.key in ('INITIAL', 'FU1', 'FU2', 'FU3', 'COLD_INITIAL', 'COLD_FU1', 'COLD_FU2', 'COLD_FU3')));
end $$;

revoke all on function public.founder_investor_email(bigint) from public, anon, authenticated;
grant execute on function public.founder_investor_email(bigint) to service_role;
