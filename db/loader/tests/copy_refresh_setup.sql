-- A made-up sheet copy for testing refresh-from-copy.sh locally (run after ci_seed.sql and transform.sql).
-- Headers as in the Pilot sheet; names and addresses are fake.
insert into sheet.tabs (name, headers) values
  ('CONFIG',   array['setting','value','note']),
  ('STARTUPS', array['startup','owner','sector','stage','raise_inr_cr','revenue','send_day','deck_link','highlight_1','highlight_2','highlight_3','active','memo_body','memo_html','desk','recommended_raise_cr','brief_html','brief_noraise_html','mailbox','blind_noraise_html','blind_subject','blind_subject_noraise','blind_hook','blind_short','blind_html','pause_reason']),
  ('INVESTORS', array['investor','contact_person','email','cc','sector','stage','cheque_inr_cr','last_contacted_any','contacted_by','do_not_contact','cold','why_line','engagement','engagement_detail']),
  ('PIPELINE', array['deal_id','startup','owner','investor','email','cc','match_type','deal_shared','date_shared','channel','thread_id','message_id','fu1_done','fu1_date','fu2_done','fu2_date','fu3_done','fu3_date','last_contact','next_action','next_due','investor_response','pass_reason','meeting_scheduled','meeting_date','meetings_held','last_meeting_date','meeting_outcome','committed_cr','deal_status','pause','notes','current_stage','days_since_contact','days_overdue','investor_said','opener_line']);
insert into sheet.rows (tab, row_no, cells, raw) values
  ('CONFIG', 2, '{"setting":"GLOBAL_PAUSE"}', '{}'),
  ('STARTUPS', 2, '{"startup":"Test Startup One","active":"Yes","send_day":"Tue","raise_inr_cr":"INR 5 Cr"}', '{}'),
  ('INVESTORS', 2, '{"investor":"Test Fund One","email":"partner@fund-one.example.test","why_line":"Backs B2B SaaS"}', '{}'),
  ('PIPELINE', 2, '{"deal_id":"D91001","startup":"Test Startup One","investor":"Test Fund One","email":"partner@fund-one.example.test","match_type":"Exact match","deal_shared":"Yes","date_shared":"2026-12-10","channel":"Email","next_action":"Follow-up 1","next_due":"2026-12-22"}', '{}'),
  ('PIPELINE', 3, '{"deal_id":"D91002","startup":"Test Startup One","investor":"Test Fund Two","email":"gp@fund-two.example.test","match_type":"Exact match","deal_shared":"No","next_action":"Initial","next_due":"2026-12-23"}', '{}');
update public.app_config set value = 'true' where key = 'copy_refresh';
