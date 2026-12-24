-- Every issue on the Board or in a cycle has an owner.
--
-- Hina is made a manager of WEB; Sara is a member.
insert into public.project_members (project_id, profile_id, role) values (t.project('WEB'), t.pid('hina'), 'manager');
create function t.owner(p_key text) returns text language sql stable security definer as $$
  select coalesce((select split_part(full_name, ' ', 1) from public.profiles where id = assignee_id), '-') || ':' || place
    from public.issues where key = p_key $$;

-- ---------------- going there ----------------
select t.login('hina');
select public.cycles_sync(t.project('WEB'));
select t.new_issue('WEB', 'Nobody''s');                                                                  -- WEB-1
select t.eq('waiting in the Worklog it needs no owner', t.owner('WEB-1'), '-:worklog');
select t.throws('it isn''t moved to the Board without one',
  $$update public.issues set place = 'board' where key = 'WEB-1'$$, '23514', 'needs an owner');
select t.throws('…nor into a cycle',
  $$update public.issues set cycle_id = t.cycle('WEB', 'current') where key = 'WEB-1'$$, '23514', 'needs an owner');
select t.throws('…an assignee isn''t an owner',
  $$update public.issues set place = 'board', coassignee_ids = array[t.pid('sara')] where key = 'WEB-1'$$, '23514', 'needs an owner');
select t.throws('…nor made on the Board without one',
  $$insert into public.issues (project_id, type_id, title, place) values (t.project('WEB'), t.type('Task'), 'x', 'board')$$, '23514', 'needs an owner');
select t.throws('…or in a cycle',
  $$insert into public.issues (project_id, type_id, title, cycle_id) values (t.project('WEB'), t.type('Task'), 'x', t.cycle('WEB', 'upcoming'))$$, '23514', 'needs an owner');
update public.issues set place = 'board', assignee_id = t.pid('sara') where key = 'WEB-1';
select t.eq('given one as it''s moved, it goes', t.owner('WEB-1'), 'Sara:board');

-- ---------------- staying there ----------------
select t.throws('there, its owner isn''t taken off',
  $$update public.issues set assignee_id = null where key = 'WEB-1'$$, '23514', 'needs an owner');
update public.issues set assignee_id = t.pid('amna') where key = 'WEB-1';
select t.eq('…but it changes hands', t.owner('WEB-1'), 'Amna:board');
update public.issues set assignee_id = null, place = 'worklog' where key = 'WEB-1';
select t.eq('…and may lose its owner on the way back to the Worklog', t.owner('WEB-1'), '-:worklog');

-- ---------------- sub-tasks ----------------
select t.new_issue('WEB', 'Step', 'Sub-task', jsonb_build_object('parent_id', t.issue('WEB-1')));          -- WEB-2
select t.new_issue('WEB', 'Hina''s step', 'Sub-task', jsonb_build_object('parent_id', t.issue('WEB-1'), 'assignee_id', t.pid('hina')));  -- WEB-3
update public.issues set coassignee_ids = array[t.pid('sara'), t.pid('amna')] where key = 'WEB-2';
update public.issues set cycle_id = t.cycle('WEB', 'current'), assignee_id = t.pid('sara') where key = 'WEB-1';
select t.eq('a sub-task without an owner takes its parent''s as they''re planned', t.owner('WEB-2'), 'Sara:cycle');
select t.eq('…no longer an assignee of it', (select coassignee_ids from public.issues where key = 'WEB-2'), array[t.pid('amna')]);
select t.eq('…one with an owner keeps theirs', t.owner('WEB-3'), 'Hina:cycle');
select t.login('sara');
select t.new_issue('WEB', 'Another step', 'Sub-task', jsonb_build_object('parent_id', t.issue('WEB-1')));  -- WEB-4
select t.eq('…and one added there is its parent''s owner''s', t.owner('WEB-4'), 'Sara:cycle');
select t.throws('a sub-task there isn''t left without one either',
  $$update public.issues set assignee_id = null where key = 'WEB-4'$$, '23514', 'needs an owner');

-- ---------------- what was there without one before the rule ----------------
select t.superuser();
select set_config('test.uid', '', false);
insert into public.issues (project_id, type_id, title, cycle_id) values (t.project('WEB'), t.type('Task'), 'From before', t.cycle('WEB', 'current'));  -- WEB-5
select t.login('sara');
select t.eq('it''s still worked on',
  t.rows($$update public.issues set status_id = t.status('WEB', 'In Progress') where key = 'WEB-5'$$), 1::bigint);
select t.superuser();
update public.cycles set start_date = current_date - 14, end_date = current_date - 1 where id = t.cycle('WEB', 'current');
update public.cycles set start_date = current_date, end_date = current_date + 13 where id = t.cycle('WEB', 'upcoming');
select t.login('hina');
select public.cycles_sync(t.project('WEB'));
select t.eq('…and rolls over with its cycle', (select cycle_id from public.issues where key = 'WEB-5'), t.cycle('WEB', '2'));
select t.throws('…but isn''t moved on without one',
  $$update public.issues set place = 'board' where key = 'WEB-5'$$, '23514', 'needs an owner');
