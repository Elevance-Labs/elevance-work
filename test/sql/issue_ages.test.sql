-- How old an issue is: since when it has the status it shows (or waits where
-- it does), and since when it has been on the Board or in a cycle that had
-- begun, until it's sent back. Both are the database's to stamp; an import's come from its history.
--
-- Hina is made a manager of WEB; Sara is a member.
insert into public.project_members (project_id, profile_id, role) values (t.project('WEB'), t.pid('hina'), 'manager');

-- Makes an issue's ages ten days old (null stays null), as if time had passed.
create function t.age(p_key text) returns void language plpgsql security definer as $$
declare
  v_uid text := current_setting('test.uid', true);
begin
  perform set_config('test.uid', '', true), set_config('app.importing', 'on', true);
  update public.issues set status_since = now() - interval '10 days',
         active_since = case when active_since is not null then now() - interval '10 days' end
   where key = p_key;
  perform set_config('test.uid', v_uid, true), set_config('app.importing', '', true);
end;
$$;
-- "status / board", in days ('-' when it has no age).
create function t.ages(p_key text) returns text language sql stable security definer as $$
  select extract(day from now() - status_since) || ' / ' || coalesce(extract(day from now() - active_since)::text, '-')
    from public.issues where key = p_key;
$$;
grant execute on function t.age(text), t.ages(text) to authenticated;

-- ---------------- on the way to the Board ----------------
select t.login('sara');
select t.new_issue('WEB', 'Proposed');                                                                 -- WEB-1
select t.eq('a proposed issue starts waiting now, and has no age yet', t.ages('WEB-1'), '0 / -');
select t.throws('nobody sets since when it has its status',
  $$update public.issues set status_since = now() - interval '1 year' where key = 'WEB-1'$$, '42501');
select t.throws('…nor its age',
  $$update public.issues set active_since = now() where key = 'WEB-1'$$, '42501');
select t.throws('…nor adds one with an age',
  $$insert into public.issues (project_id, type_id, title, status_since) values (t.project('WEB'), t.type('Task'), 'Old', now() - interval '1 year')$$, '42501');
select t.age('WEB-1');
update public.issues set title = 'Reworded', priority = 'high' where key = 'WEB-1';
select t.eq('changing anything else doesn''t start it again', t.ages('WEB-1'), '10 / -');
select t.login('hina');
update public.issues set place = 'worklog' where key = 'WEB-1';
select t.eq('accepted, it waits in the Worklog from now', t.ages('WEB-1'), '0 / -');
select t.age('WEB-1');
update public.issues set assignee_id = coalesce(assignee_id, t.pid('sara')), place = 'board' where key = 'WEB-1';
select t.eq('on the Board both start, though it''s the same To Do behind it', t.ages('WEB-1'), '0 / 0');
select t.login('sara');
select t.new_issue('WEB', 'Part', 'Sub-task', jsonb_build_object('parent_id', t.issue('WEB-1')));       -- WEB-2
select t.eq('a sub-task there has its own', t.ages('WEB-2'), '0 / 0');

-- ---------------- on the Board ----------------
select t.age('WEB-1');
update public.issues set status_id = t.status('WEB', 'In Progress') where key = 'WEB-1';
select t.eq('a new status starts that one only', t.ages('WEB-1'), '0 / 10');
select t.age('WEB-1');
update public.issues set status_id = t.status('WEB', 'In Progress'), rank = 5 where key = 'WEB-1';
select t.eq('the same status again doesn''t', t.ages('WEB-1'), '10 / 10');
select t.login('hina');
select public.cycles_sync(t.project('WEB'));
update public.issues set assignee_id = coalesce(assignee_id, t.pid('sara')), cycle_id = t.cycle('WEB', 'current') where key = 'WEB-1';
select t.eq('…nor does going from the Board into a cycle', t.ages('WEB-1'), '10 / 10');
update public.issues set place = 'worklog' where key = 'WEB-1';
select t.eq('sent back, it waits from now and loses its age', t.ages('WEB-1'), '0 / -');
update public.issues set assignee_id = coalesce(assignee_id, t.pid('sara')), place = 'board' where key = 'WEB-1';
select t.eq('…which starts again when it''s planned again', t.ages('WEB-1'), '0 / 0');

-- ---------------- cycles ----------------
select t.new_issue('WEB', 'Now', 'Task', jsonb_build_object('cycle_id', t.cycle('WEB', 'current')));     -- WEB-3
select t.new_issue('WEB', 'Next', 'Task', jsonb_build_object('cycle_id', t.cycle('WEB', 'upcoming')));   -- WEB-4
select t.eq('in the current cycle it ages at once', t.ages('WEB-3'), '0 / 0');
select t.eq('…in the upcoming one not yet', t.ages('WEB-4'), '0 / -');
select t.age('WEB-3');
select t.age('WEB-4');
select t.superuser();
create temp table before as select id, updated_at from public.issues;
update public.cycles set start_date = start_date - 14, end_date = end_date - 14 where project_id = t.project('WEB');
select t.login('hina');
select public.cycles_sync(t.project('WEB'));
select t.eq('rolled into the next cycle, it''s as old as it was', t.ages('WEB-3'), '10 / 10');
select t.eq('…and what was planned into that one ages from its beginning', t.ages('WEB-4'), '10 / 0');
select t.superuser();
select t.ok('…which isn''t an update to it',
  (select i.updated_at = b.updated_at from public.issues i join before b using (id) where key = 'WEB-4'));

-- ---------------- the workflow changes under it ----------------
select t.login('hina');
select t.new_issue('WEB', 'Waiting', 'Task');                                                            -- WEB-5
select t.age('WEB-5');
select t.superuser();
insert into public.project_statuses (project_id, name, category) values (t.project('WEB'), 'Selected', 'todo');
update public.issues set status_id = t.status('WEB', 'Selected') where key = 'WEB-5';
select t.eq('another To Do kept behind waiting work isn''t a change', t.ages('WEB-5'), '10 / -');

-- ---------------- worked out from history (an import; those from before) ----------------
select set_config('test.uid', '', false);
select set_config('app.importing', 'on', false);
insert into public.cycles (project_id, number, name, state, start_date, end_date)
values (t.project('OPS'), 1, 'Cycle 1', 'past', current_date - 40, current_date - 27),
       (t.project('OPS'), 2, 'Cycle 2', 'past', current_date - 26, current_date - 13),
       (t.project('OPS'), 3, 'Cycle 3', 'current', current_date - 12, current_date + 1),
       (t.project('OPS'), 4, 'Cycle 4', 'upcoming', current_date + 2, current_date + 15);
update public.projects set disabled_features = '{}' where key = 'OPS';
insert into public.issues (project_id, type_id, title, number, status_id, place, cycle_id, created_at)
select t.project('OPS'), t.type(ty), ti, n, t.status('OPS', st), pl::public.issue_place, case when cy <> '' then t.cycle('OPS', cy) end, now() - interval '50 days'
  from (values ('Task', 'Made on the Board', 101, 'To Do', 'board', ''),
               ('Task', 'Moved about', 102, 'In Progress', 'board', ''),
               ('Task', 'Rolled over', 103, 'In Progress', 'cycle', '3'),
               ('Task', 'Out before it began', 104, 'To Do', 'worklog', ''),
               ('Task', 'Coming up', 105, 'To Do', 'cycle', '4'),
               ('Task', 'Never planned', 106, 'To Do', 'worklog', ''),
               ('Task', 'Sent back', 107, 'To Do', 'worklog', ''),
               ('Task', 'Board to cycle', 108, 'To Do', 'cycle', '3'),
               ('Task', 'Back and planned again', 109, 'To Do', 'board', ''),
               ('Task', 'Out of a cycle and in again', 110, 'To Do', 'cycle', '3')) v (ty, ti, n, st, pl, cy);
create function t.past(p_n integer, p_days integer, p_field text, p_from text, p_to text) returns void language sql as $$
  insert into public.issue_events (issue_id, project_id, field, from_value, to_value, from_id, to_id, created_at)
  select id, project_id, p_field, p_from, p_to,
         case when p_field = 'cycle' then t.cycle('OPS', p_from) end, case when p_field = 'cycle' then t.cycle('OPS', p_to) end,
         now() - make_interval(days => p_days)
    from public.issues where key = 'OPS-' || p_n;
$$;
select t.past(102, 30, 'place', 'Worklog', 'Board'), t.past(102, 20, 'status', 'To Do', 'In Progress');
select t.past(103, 45, 'cycle', null, '1'), t.past(103, 35, 'status', 'To Do', 'In Progress'),
       t.past(103, 26, 'cycle', '1', '2'), t.past(103, 12, 'cycle', '2', '3');
select t.past(104, 45, 'cycle', null, '1'), t.past(104, 43, 'cycle', '1', null);
select t.past(105, 5, 'place', 'Worklog', 'Cycle'), t.past(105, 5, 'cycle', null, '4');
select t.past(107, 30, 'place', 'Worklog', 'Board'), t.past(107, 8, 'place', 'Board', 'Worklog');
select t.past(108, 30, 'place', 'Worklog', 'Board'), t.past(108, 9, 'place', 'Board', 'Cycle'), t.past(108, 9, 'cycle', null, '3');
select t.past(109, 30, 'place', 'Worklog', 'Board'), t.past(109, 20, 'place', 'Board', 'Worklog'), t.past(109, 6, 'place', 'Worklog', 'Board');
select t.past(110, 35, 'cycle', null, '1'), t.past(110, 28, 'cycle', '1', null), t.past(110, 7, 'cycle', null, '3');
select set_config('app.importing', '', false);
select public.issue_ages_from_history(t.project('OPS'));
select t.ok('import mode is left as it was', not public.importing());
select t.eq('made on the Board: from then', t.ages('OPS-101'), '50 / 50');
select t.eq('moved there, then started', t.ages('OPS-102'), '20 / 30');
select t.eq('its first cycle counts, from the day it began, not the one it''s in',
  (select ages like '35 / %' and split_part(ages, ' / ', 2)::int between 39 and 40 from t.ages('OPS-103') ages), true);
select t.eq('taken out before the cycle began: no age; it waits since then', t.ages('OPS-104'), '43 / -');
select t.eq('in an upcoming cycle: no age yet; its status since it was planned', t.ages('OPS-105'), '5 / -');
select t.eq('never planned: waiting since it was made', t.ages('OPS-106'), '50 / -');
select t.eq('sent back: waiting since then, with no age', t.ages('OPS-107'), '8 / -');
select t.eq('…and planned again: from then', t.ages('OPS-109'), '6 / 6');
select t.eq('…also when only the cycles it was in say so', t.ages('OPS-110'), '7 / 7');
select t.eq('from the Board into a cycle it kept its status', t.ages('OPS-108'), '30 / 30');
select t.eq('another project''s are left alone', t.ages('WEB-3'), '10 / 10');
select t.eq('none of it is history, or news',
  (select count(*) from public.issue_events e join public.issues i on i.id = e.issue_id where i.key = 'OPS-101'), 0::bigint);
select t.login('amna');
select t.throws('clients can''t run it', $$select public.issue_ages_from_history(null)$$, '42501');
