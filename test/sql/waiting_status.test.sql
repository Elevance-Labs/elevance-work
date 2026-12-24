-- Work in Triage or the Worklog has no status of its own: it can't be given
-- one, takes the first To Do status when it's planned, loses it when it's
-- sent back, and is closed (or reopened) there only by those who plan.
--
-- Hina is made a manager of WEB; Sara is a member.
insert into public.project_members (project_id, profile_id, role) values (t.project('WEB'), t.pid('hina'), 'manager');
create function t.at(p_key text) returns text language sql stable security definer as $$
  select i.place || ':' || s.name || ':' || (i.resolved_at is not null) from public.issues i
    join public.project_statuses s on s.id = i.status_id where i.key = p_key;
$$;
create function t.last(p_key text) returns text language sql stable security definer as $$
  select string_agg(field || ' ' || coalesce(from_value, '-') || '>' || coalesce(to_value, '-'), ', ' order by field desc)
    from public.issue_events e where issue_id = t.issue(p_key)
     and created_at = (select max(created_at) from public.issue_events where issue_id = e.issue_id);
$$;
grant execute on function t.at(text), t.last(text) to authenticated;

-- ---------------- waiting ----------------
select t.login('sara');
select t.new_issue('WEB', 'Proposed', 'Task', jsonb_build_object('status_id', t.status('WEB', 'In Progress')));   -- WEB-1
select t.eq('what''s proposed has no status, whatever was asked', t.at('WEB-1'), 'triage:To Do:false');
select t.throws('it can''t be given one in Triage',
  $$update public.issues set status_id = t.status('WEB', 'In Progress') where key = 'WEB-1'$$, '23514', 'Work in Triage has no status');
select t.throws('…nor finished there',
  $$update public.issues set status_id = t.status('WEB', 'Done') where key = 'WEB-1'$$, '23514', 'Accept it from Triage');
select t.login('hina');
select t.throws('…not by a manager either',
  $$update public.issues set status_id = t.status('WEB', 'Done') where key = 'WEB-1'$$, '23514', 'Accept it from Triage');
update public.issues set place = 'worklog' where key = 'WEB-1';
select t.throws('nor in the Worklog, by anyone',
  $$update public.issues set status_id = t.status('WEB', 'In Progress') where key = 'WEB-1'$$, '23514', 'Work in Worklog has no status');
select t.ok('the rest of it is edited as ever',
  t.rows($$update public.issues set title = 'Accepted', priority = 'high' where key = 'WEB-1'$$) = 1);

-- ---------------- planned, and sent back ----------------
update public.issues set assignee_id = t.pid('sara') where key = 'WEB-1';  -- what's planned has an owner
update public.issues set place = 'board' where key = 'WEB-1';
select t.eq('on the Board it starts at the first To Do status', t.at('WEB-1'), 'board:To Do:false');
select t.eq('…which only the move itself says', t.last('WEB-1'), 'place Worklog>Board');
select t.login('sara');
update public.issues set status_id = t.status('WEB', 'In Progress') where key = 'WEB-1';
select t.new_issue('WEB', 'Part one', 'Sub-task', jsonb_build_object('parent_id', t.issue('WEB-1')));                 -- WEB-2
select t.new_issue('WEB', 'Part two', 'Sub-task', jsonb_build_object('parent_id', t.issue('WEB-1')));                 -- WEB-3
update public.issues set status_id = t.status('WEB', 'Done') where key = 'WEB-2';
update public.issues set status_id = t.status('WEB', 'In Review') where key = 'WEB-3';
select t.login('hina');
update public.issues set place = 'worklog' where key = 'WEB-1';
select t.eq('sent back, it loses its status', t.at('WEB-1'), 'worklog:To Do:false');
select t.eq('…and history says from what', t.last('WEB-1'), 'status In Progress>Worklog, place Board>Worklog');
select t.eq('its sub-tasks lose theirs, but a finished one stays done',
  t.at('WEB-2') || ' ' || t.at('WEB-3'), 'worklog:Done:true worklog:To Do:false');
select t.superuser();
select t.eq('whoever watches is told where it went',
  (select detail from public.notifications where issue_id = t.issue('WEB-1') and kind = 'status_changed' and recipient_id = t.pid('sara')
    order by created_at desc limit 1), 'Worklog');
select t.login('hina');
update public.issues set assignee_id = coalesce(assignee_id, t.pid('sara')), place = 'board', status_id = t.status('WEB', 'In Review') where key = 'WEB-1';
select t.eq('it may be planned straight into another status', t.at('WEB-1'), 'board:In Review:false');
select t.eq('…from the Worklog', t.last('WEB-1'), 'status Worklog>In Review, place Worklog>Board');

-- ---------------- closed in the Worklog ----------------
select t.new_issue('WEB', 'Not doing this', 'Task');                                                                  -- WEB-4
select t.login('sara');
select t.throws('a member doesn''t close work in the Worklog',
  $$update public.issues set status_id = t.status('WEB', 'Done') where key = 'WEB-4'$$, '42501', 'close work');
select t.login('hina');
update public.issues set status_id = t.status('WEB', 'Done') where key = 'WEB-4';
select t.eq('a manager does', t.at('WEB-4') || ' ' || t.last('WEB-4'), 'worklog:Done:true status Worklog>Done');
select t.login('sara');
select t.throws('…and a member doesn''t reopen it',
  $$update public.issues set status_id = t.status('WEB', 'To Do') where key = 'WEB-4'$$, '42501', 'reopen work');
select t.login('hina');
update public.issues set status_id = t.status('WEB', 'In Progress') where key = 'WEB-4';
select t.eq('reopened, it waits again, with no status', t.at('WEB-4') || ' ' || t.last('WEB-4'), 'worklog:To Do:false status Done>Worklog');
update public.issues set status_id = t.status('WEB', 'Done') where key = 'WEB-4';
update public.issues set assignee_id = coalesce(assignee_id, t.pid('sara')), place = 'board' where key = 'WEB-4';
select t.eq('what''s closed stays closed when it''s moved', t.at('WEB-4'), 'board:Done:true');
select t.new_issue('WEB', 'A theme', 'Epic');                                                                         -- WEB-5
select t.throws('an epic has no status either',
  $$update public.issues set status_id = t.status('WEB', 'In Progress') where key = 'WEB-5'$$, '23514');
update public.issues set status_id = t.status('WEB', 'Done') where key = 'WEB-5';
select t.eq('…but is closed where it is', t.at('WEB-5'), 'worklog:Done:true');

-- ---------------- a restricted workflow ----------------
select t.login('amna');
select public.project_workflow_save(t.project('WEB'), true, jsonb_build_array(
  jsonb_build_object('from', t.status('WEB', 'To Do'), 'to', t.status('WEB', 'In Progress'))));
select t.login('hina');
select t.new_issue('WEB', 'Held to it', 'Task');                                                                      -- WEB-6
select t.throws('planned into a status the workflow doesn''t start with: refused',
  $$update public.issues set place = 'board', status_id = t.status('WEB', 'In Review') where key = 'WEB-6'$$, '23514', 'from To Do to In Review');
update public.issues set assignee_id = coalesce(assignee_id, t.pid('sara')), place = 'board', status_id = t.status('WEB', 'In Progress') where key = 'WEB-6';
update public.issues set place = 'worklog' where key = 'WEB-6';
select t.eq('sending work back is no workflow move', t.at('WEB-6'), 'worklog:To Do:false');
update public.issues set status_id = t.status('WEB', 'Done') where key = 'WEB-6';
select t.eq('nor is closing it there', t.at('WEB-6'), 'worklog:Done:true');

-- ---------------- the statuses themselves ----------------
select t.login('amna');
select t.new_issue('WEB', 'Waiting', 'Task');                                                                         -- WEB-7
insert into public.project_statuses (project_id, name, category) values (t.project('WEB'), 'Ready', 'todo');
delete from public.issues where key in ('WEB-1', 'WEB-4');
delete from public.project_statuses where id = t.status('WEB', 'To Do');
select t.eq('a To Do status goes although waiting work held it, with nothing to say in its history',
  t.at('WEB-7') || ' ' || t.last('WEB-7'), 'worklog:Ready:false created ->WEB-7');
update public.issues set assignee_id = coalesce(assignee_id, t.pid('sara')), place = 'board' where key = 'WEB-7';
insert into public.project_statuses (project_id, name, category) values (t.project('WEB'), 'Next', 'todo');
select t.throws('…but not one that planned work is in', $$delete from public.project_statuses where id = t.status('WEB', 'Ready')$$, '23503');
select t.login('sara');
select t.throws('the label is the database''s own', $$select public.issue_status_label('worklog', t.status('WEB', 'Done'))$$, '42501');
