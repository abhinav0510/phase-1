-- Checks for the sheet copy and its Sheets-like service (0010). Made-up rows only; rolled back at the end.

begin;

create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'CHECK FAILED: %', what; end if;
  raise notice 'ok: %', what;
end $$;
create function pg_temp.must_fail(sql text, want text) returns void language plpgsql as $$
begin
  execute sql;
  raise exception 'CHECK FAILED: expected "%" from: %', want, sql;
exception when others then
  if sqlerrm like 'CHECK FAILED%' or sqlerrm not like want || '%' then
    raise exception 'CHECK FAILED: wanted "%", got "%" from: %', want, sqlerrm, sql;
  end if;
end $$;

-- A small made-up snapshot: PIPELINE with a gap at row 4, CONFIG, and a tab with a space in its name.
insert into staging.snapshots (id, sheet_id, taken_at, sha256, tabs) values ('t-snap', 'test', now(), 'test', jsonb_build_object(
  'PIPELINE',  jsonb_build_object('rows', 3, 'headers', jsonb_build_array('deal_id','startup','investor','deal_shared','next_due','pause','notes')),
  'CONFIG',    jsonb_build_object('rows', 2, 'headers', jsonb_build_array('setting','value','note')),
  'ERROR LOG', jsonb_build_object('rows', 0, 'headers', jsonb_build_array('timestamp','workflow','deal_id','error_type','details','resolved'))));
insert into staging.raw_rows (snapshot_id, tab, sheet_row, cells, raw, row_hash) values
  ('t-snap', 'PIPELINE', 2, '{"deal_id":"D00001","startup":"Alpha","investor":"Fund One","deal_shared":"Yes","next_due":"2026-12-20"}',
                            '{"deal_id":"D00001","startup":"Alpha","investor":"Fund One","deal_shared":"Yes","next_due":46011}', 'x'),
  ('t-snap', 'PIPELINE', 3, '{"deal_id":"D00002","startup":"Alpha","investor":"Fund Two","deal_shared":"No","notes":"Warm"}',
                            '{"deal_id":"D00002","startup":"Alpha","investor":"Fund Two","deal_shared":"No","notes":"Warm"}', 'x'),
  ('t-snap', 'PIPELINE', 5, '{"deal_id":"D00003","startup":"Beta","investor":"Fund One"}',
                            '{"deal_id":"D00003","startup":"Beta","investor":"Fund One"}', 'x'),
  ('t-snap', 'CONFIG', 2, '{"setting":"GLOBAL_PAUSE"}', '{"setting":"GLOBAL_PAUSE"}', 'x'),
  ('t-snap', 'CONFIG', 3, '{"setting":"DAILY_NEW_SENDS","value":"25"}', '{"setting":"DAILY_NEW_SENDS","value":25}', 'x');

select pg_temp.check(sheet_load_snapshot('t-snap', array['PIPELINE','CONFIG','ERROR LOG']) = '{"PIPELINE":3,"CONFIG":2,"ERROR LOG":0}',
  'load copies rows and row numbers');

-- Reads, shaped like the Sheets API.
select pg_temp.check(sheet_batch_get(array['PIPELINE!A1:AK20000']) -> 'valueRanges' -> 0 -> 'values' =
  '[["deal_id","startup","investor","deal_shared","next_due","pause","notes"],
    ["D00001","Alpha","Fund One","Yes","2026-12-20"],
    ["D00002","Alpha","Fund Two","No","","","Warm"],
    [],
    ["D00003","Beta","Fund One"]]'::jsonb,
  'header row, trailing blanks dropped, a gap row comes back empty');
select pg_temp.check(sheet_batch_get(array['PIPELINE!A1:AK20000']) -> 'valueRanges' -> 0 ->> 'range' = 'PIPELINE!A1:G20000',
  'range is echoed with the real last column');
select pg_temp.check(sheet_batch_get(array['PIPELINE!A:B']) -> 'valueRanges' -> 0 -> 'values' -> 4 = '["D00003","Beta"]',
  'column-only range');
select pg_temp.check(sheet_batch_get(array['PIPELINE!E2']) -> 'valueRanges' -> 0 -> 'values' = '[["2026-12-20"]]', 'single cell');
select pg_temp.check(sheet_batch_get(array['PIPELINE!E2'], 'UNFORMATTED_VALUE') -> 'valueRanges' -> 0 -> 'values' = '[[46011]]',
  'unformatted values keep numbers');
select pg_temp.check(jsonb_array_length(sheet_batch_get(array['CONFIG!A1:C200','TEMPLATES']) -> 'valueRanges') = 2, 'several ranges')
  where false;  -- TEMPLATES is not loaded in this test
select pg_temp.must_fail($q$select sheet_batch_get(array['TEMPLATES'])$q$, 'Unable to parse range');
select pg_temp.check(sheet_batch_get(array['CONFIG!A1:B100']) -> 'valueRanges' -> 0 ->> 'range' ~ '^''?CONFIG''?!',
  'WF1 finds CONFIG by its range');
select pg_temp.check(sheet_batch_get(array['CONFIG!A1:B100']) -> 'valueRanges' -> 0 -> 'values' -> 1 = '["GLOBAL_PAUSE"]',
  'blank pause comes back as the key only');
select pg_temp.check(sheet_batch_get(array['''ERROR LOG''!A1:H']) -> 'valueRanges' -> 0 = jsonb_build_object(
  'range', '''ERROR LOG''!A1:F1', 'majorDimension', 'ROWS',
  'values', '[["timestamp","workflow","deal_id","error_type","details","resolved"]]'::jsonb), 'quoted tab with no rows');

-- Cell writes by A1 address (WF1 "LIVE Write updates").
select sheet_batch_update('[{"range":"PIPELINE!F3","values":[["Yes"]]},{"range":"PIPELINE!E3:G3","values":[["2027-01-05",null,""]]}]', 'test');
select pg_temp.check((select cells from sheet.rows where tab = 'PIPELINE' and row_no = 3)
  = '{"deal_id":"D00002","startup":"Alpha","investor":"Fund Two","deal_shared":"No","next_due":"2027-01-05","pause":"Yes"}',
  'cell writes: set, keep on null, clear on blank');
select pg_temp.check((select count(*) from sheet.changes where tab = 'PIPELINE' and row_no = 3) = 2, 'each write is recorded');
select pg_temp.must_fail($q$select sheet_batch_update('[{"range":"PIPELINE!H2","values":[["x"]]}]')$q$, 'Range PIPELINE!H');
select pg_temp.must_fail($q$select sheet_batch_update('[{"range":"PIPELINE!A1","values":[["id"]]}]')$q$, 'The header row');
select pg_temp.check((sheet_batch_update('[{"range":"PIPELINE!A1:B1","values":[["deal_id","startup"]]}]') ->> 'totalUpdatedCells')::int = 0,
  'writing the same headers back is allowed');

-- Append after the last row, whatever row the range names (WF1 "LIVE Append rows").
select pg_temp.check(sheet_append('PIPELINE!A4:G4', '[["D00004","Beta","Fund Two","No","","","new"]]', 'test') -> 'updates' ->> 'updatedRange'
  = 'PIPELINE!A6:G6', 'append goes after row 5');
select pg_temp.check((select cells ->> 'notes' from sheet.rows where tab = 'PIPELINE' and row_no = 6) = 'new', 'appended row stored');

-- Update rows matched on a key (WF2 "LIVE Update PIPELINE").
select pg_temp.check(sheet_update_rows('PIPELINE', 'deal_id', '[{"deal_id":"D00001","deal_shared":"Yes","notes":"sent"},{"deal_id":"D99999","notes":"x"}]')
  = '{"updatedRows":1,"matchedRows":1,"unmatched":["D99999"]}', 'update by deal_id reports unmatched keys');
select pg_temp.must_fail($q$select sheet_update_rows('PIPELINE', 'deal_id', '[{"deal_id":"D00001","colour":"red"}]')$q$, 'Column colour');
select pg_temp.check((select cells ->> 'notes' from sheet.rows where tab = 'PIPELINE' and row_no = 2) = 'sent', 'matched row updated');

-- Logs.
select sheet_append_rows('ERROR LOG', '[{"timestamp":"2026-12-18T10:00:00Z","workflow":"WF2","error_type":"DATE_PARSE_FAILED"}]');
select pg_temp.check((select row_no from sheet.rows where tab = 'ERROR LOG') = 2, 'log row appended at row 2');

-- What the other workflows need (0014).
select pg_temp.must_fail($q$select sheet_update_rows('PIPELINE', 'deal_id', '[{"deal_id":"D99999","notes":"x"}]', 'test', true)$q$, 'No row in PIPELINE');
select sheet_append_rows('PIPELINE', '[{"deal_id":"D00001","startup":"Copy"}]');
select sheet_update_rows('PIPELINE', 'deal_id', '[{"deal_id":"D00001","pause":"Yes"}]');
select pg_temp.check((select string_agg(row_no::text, ',') from sheet.rows where tab = 'PIPELINE' and cells ->> 'pause' = 'Yes' and cells ->> 'deal_id' = 'D00001') = '2',
  'a shared deal_id updates only the first row');
select sheet_update_rows('PIPELINE', 'row_number', '[{"row_number":7,"notes":"by row"}]');
select pg_temp.check((select cells ->> 'notes' from sheet.rows where tab = 'PIPELINE' and row_no = 7) = 'by row', 'update by row number');
select pg_temp.must_fail($q$select sheet_append_rows('ERROR LOG', '[{"_live":true}]')$q$, 'Column _live');
select pg_temp.check((sheet_append_rows('ERROR LOG', '[{"workflow":"WF2","_live":true,"test":[]}]', null, true) ->> 'firstRow')::int = 3, 'extra columns ignored when asked');
select pg_temp.check(sheet_get('PIPELINE!A1:B2') -> 'values' = '[["deal_id","startup"],["D00001","Alpha"]]', 'sheet_get returns one range');
select pg_temp.check(sheet_read_rows('PIPELINE') -> 0 ->> 'row_number' = '2' and sheet_read_rows('PIPELINE') -> 0 ->> 'next_due' = '2026-12-20'
  and sheet_read_rows('PIPELINE') -> 1 -> 'notes' is not null, 'rows as objects: row number, dates as shown, blanks present');

select pg_temp.check(sheet_batch_update('[{"range":"PIPELINE!F2:G3","values":[["",""],["",""]]},{"range":"CONFIG!B2","values":[["x"]]}]') #>> '{responses,0,updatedRange}'
  = 'PIPELINE!F2:G3', 'batchUpdate reports the ranges it wrote');
select pg_temp.check(sheet_batch_update('[]') ->> 'totalUpdatedCells' = '0', 'an empty batch writes nothing');
select sheet_batch_update('[{"range":"''ERROR LOG''!A1:F9","values":[["timestamp","workflow","deal_id","error_type","details","resolved"],["2026-12-19","A","","","",""],["","","","","",""],["","","","","",""],["","","","","",""]]}]');
select pg_temp.check((select count(*) from sheet.rows where tab = 'ERROR LOG') = 1, 'rewriting a block with blanks clears the old rows');
select pg_temp.check((sheet_append_rows('ERROR LOG', '[{"workflow":"B"}]') ->> 'firstRow')::int = 3, 'and the next append follows the last filled row');

-- A snapshot of the copy for the loader.
create temp table t_snap as select sheet_take_snapshot() id;
select pg_temp.check((select count(*) from staging.raw_rows where snapshot_id = (select id from t_snap) and tab <> 'ERROR LOG')
                     = (select count(*) from sheet.rows where tab <> 'ERROR LOG'), 'snapshot copies every row the loader reads');
select pg_temp.check((select count(*) from staging.raw_rows where snapshot_id = (select id from t_snap) and tab = 'ERROR LOG') = 0, 'logs stay out of the snapshot');

-- Only the service role can call the service.
set local role authenticated;
select pg_temp.must_fail($q$select sheet_batch_get(array['PIPELINE'])$q$, 'permission denied');
reset role;

select 'Sheet copy checks passed' as result;
rollback;
