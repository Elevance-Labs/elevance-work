-- Closing an issue: refused while it's flagged or has sub-tasks still open.

select t.login('amna');
select t.new_issue('WEB', 'Payment page', 'Task', '{"place":"board"}');                                          -- WEB-1
select t.new_issue('WEB', 'Card form', 'Sub-task', jsonb_build_object('parent_id', t.issue('WEB-1')));           -- WEB-2
select t.new_issue('WEB', 'Receipt', 'Sub-task', jsonb_build_object('parent_id', t.issue('WEB-1')));             -- WEB-3
select t.login('sara');

-- ---------------- both, then each ----------------
update public.issues set flag_reason = 'Waiting on the bank' where key = 'WEB-1';
select t.throws('flagged, with open sub-tasks: both are named',
  $$update public.issues set status_id = t.status('WEB', 'Done') where key = 'WEB-1'$$, '23514',
  'WEB-1 can''t be closed yet: remove its flag and close its open sub-tasks (WEB-2, WEB-3).');
update public.issues set status_id = t.status('WEB', 'In Review') where key = 'WEB-1';
select t.eq('it still moves to a status that isn''t done',
  (select status_id from public.issues where key = 'WEB-1'), t.status('WEB', 'In Review'));
update public.issues set flag_reason = null where key = 'WEB-1';
update public.issues set status_id = t.status('WEB', 'Done') where key = 'WEB-2';
select t.throws('the sub-task left is the one named',
  $$update public.issues set status_id = t.status('WEB', 'Done') where key = 'WEB-1'$$, '23514',
  'WEB-1 can''t be closed yet: close its open sub-tasks (WEB-3).');

-- ---------------- a sub-task has its own flag ----------------
update public.issues set flag_reason = 'Wording' where key = 'WEB-3';
select t.throws('a flagged sub-task can''t be closed either',
  $$update public.issues set status_id = t.status('WEB', 'Done') where key = 'WEB-3'$$, '23514',
  'WEB-3 can''t be closed yet: remove its flag.');
update public.issues set flag_reason = null, status_id = t.status('WEB', 'Done') where key = 'WEB-3';
select t.ok('one save may remove the flag and close it',
  (select resolved_at is not null and flag_reason is null from public.issues where key = 'WEB-3'));
update public.issues set status_id = t.status('WEB', 'Done') where key = 'WEB-1';
select t.ok('with nothing in the way it closes', (select resolved_at is not null from public.issues where key = 'WEB-1'));

-- ---------------- closed already ----------------
update public.issues set status_id = t.status('WEB', 'To Do') where key = 'WEB-3';
update public.issues set flag_reason = 'Look again' where key = 'WEB-1';
update public.issues set title = 'The payment page' where key = 'WEB-1';
select t.ok('what''s closed stays closed, and can be edited',
  (select resolved_at is not null and title = 'The payment page' from public.issues where key = 'WEB-1'));

-- ---------------- in the Worklog, and an epic ----------------
select t.login('amna');
select t.new_issue('WEB', 'Checkout', 'Epic', '{"place":"worklog"}');                                            -- WEB-4
select t.new_issue('WEB', 'Basket', 'Task', jsonb_build_object('place', 'worklog', 'parent_id', t.issue('WEB-4'))); -- WEB-5
select t.new_issue('WEB', 'Totals', 'Sub-task', jsonb_build_object('parent_id', t.issue('WEB-5')));              -- WEB-6
select t.throws('closing in the Worklog asks the same',
  $$update public.issues set status_id = t.status('WEB', 'Done') where key = 'WEB-5'$$, '23514', 'sub-tasks (WEB-6)');
update public.issues set flag_reason = 'On hold' where key = 'WEB-4';
select t.throws('a flagged epic can''t be closed',
  $$update public.issues set status_id = t.status('WEB', 'Done') where key = 'WEB-4'$$, '23514', 'remove its flag.');
update public.issues set flag_reason = null where key = 'WEB-4';
update public.issues set status_id = t.status('WEB', 'Done') where key = 'WEB-4';
select t.ok('…but its open issues aren''t sub-tasks: they don''t hold it',
  (select resolved_at is not null from public.issues where key = 'WEB-4'));
