-- Where issues sit (Triage, Worklog, Board, cycles), who moves them, the
-- cycles time makes and ends, the board's columns, and releases.
--
-- Hina is made a manager of WEB; Sara is a member, Omar a viewer.
select t.login('hina');
select t.throws('someone who can''t see a project can''t sync it', $$select public.cycles_sync(t.project('WEB'))$$, '42501');
select t.superuser();
insert into public.project_members (project_id, profile_id, role) values (t.project('WEB'), t.pid('hina'), 'manager');

-- ---------------- cycles are made by time ----------------
select t.login('omar');
select public.cycles_sync(t.project('WEB'));
select t.eq('anyone who sees the project brings its cycles up to date: one current, one upcoming',
  (select string_agg(number || ':' || state || ':' || name, ',' order by number) from public.cycles where project_id = t.project('WEB')),
  '1:current:Cycle 1,2:upcoming:Cycle 2');
select t.eq('the first starts on this week''s Monday and runs the project''s two weeks',
  (select (extract(isodow from start_date), end_date - start_date + 1)::text from public.cycles where id = t.cycle('WEB', 'current')),
  '(1,14)');
select t.eq('…the next starts the day after',
  (select start_date from public.cycles where id = t.cycle('WEB', 'upcoming')),
  (select end_date + 1 from public.cycles where id = t.cycle('WEB', 'current')));
select public.cycles_sync(t.project('WEB'));
select t.eq('syncing again changes nothing', (select count(*) from public.cycles), 2::bigint);
select t.throws('nobody makes a cycle by hand',
  $$insert into public.cycles (project_id, number, name, state, start_date, end_date)
    values (t.project('WEB'), 9, 'Mine', 'upcoming', '2030-01-01', '2030-01-14')$$, '42501');
select t.login('hina');
select t.throws('…nor moves its dates',
  $$update public.cycles set end_date = end_date + 7 where id = t.cycle('WEB', 'current')$$, '42501');
select t.login('sara');
select public.cycles_sync(t.project('OPS'));
select t.eq('a project with cycles off has none', (select count(*) from public.cycles where project_id = t.project('OPS')), 0::bigint);

-- ---------------- members propose, managers place ----------------
select t.login('sara');
select t.new_issue('WEB', 'Proposed', 'Story', '{"story_points": 3}');                -- WEB-1
select t.eq('what a member adds waits in Triage', (select place from public.issues where key = 'WEB-1'), 'triage'::public.issue_place);
select t.throws('a member can''t add to the Board',
  $$select t.new_issue('WEB', 'x', 'Task', '{"place": "board"}')$$, '42501');
select t.throws('…nor straight into a cycle',
  $$select t.new_issue('WEB', 'x', 'Task', jsonb_build_object('cycle_id', t.cycle('WEB', 'current')))$$, '42501');
select t.throws('…nor take it out of Triage',
  $$update public.issues set place = 'worklog' where key = 'WEB-1'$$, '42501');
select t.ok('…but still edits it', t.rows($$update public.issues set title = 'Proposed story' where key = 'WEB-1'$$) = 1);

select t.login('hina');
select t.new_issue('WEB', 'Planned', 'Task', '{"story_points": 2}');                  -- WEB-2
select t.eq('what a manager adds goes to the worklog', (select place from public.issues where key = 'WEB-2'), 'worklog'::public.issue_place);
update public.issues set place = 'worklog' where key = 'WEB-1';
select t.eq('a manager accepts from Triage', (select place from public.issues where key = 'WEB-1'), 'worklog'::public.issue_place);
update public.issues set assignee_id = coalesce(assignee_id, t.pid('sara')), cycle_id = t.cycle('WEB', 'current') where key = 'WEB-1';
select t.eq('naming a cycle puts it in the cycle',
  (select place || ':' || (cycle_id = t.cycle('WEB', 'current')) from public.issues where key = 'WEB-1'), 'cycle:true');
update public.issues set assignee_id = coalesce(assignee_id, t.pid('sara')), place = 'board' where key = 'WEB-2';
select t.eq('…and the board takes issues too', (select place::text || ':' || (cycle_id is null) from public.issues where key = 'WEB-2'), 'board:true');
select t.throws('a cycle needs naming',
  $$update public.issues set place = 'cycle' where key = 'WEB-2'$$, '23514');
select t.new_issue('WEB', 'Launch', 'Epic');                                          -- WEB-3
select t.throws('an epic stays in the worklog',
  $$update public.issues set place = 'board' where key = 'WEB-3'$$, '23514');
select t.new_issue('WEB', 'Later', 'Task', jsonb_build_object('cycle_id', t.cycle('WEB', 'upcoming'), 'story_points', 1)); -- WEB-4
select t.eq('a manager plans into the upcoming cycle', (select cycle_id from public.issues where key = 'WEB-4'), t.cycle('WEB', 'upcoming'));

select t.login('sara');
select t.new_issue('WEB', 'Step', 'Sub-task', jsonb_build_object('parent_id', t.issue('WEB-1')));  -- WEB-5
select t.eq('a member adds a sub-task, which sits with its parent',
  (select place || ':' || (cycle_id = t.cycle('WEB', 'current')) from public.issues where key = 'WEB-5'), 'cycle:true');
select t.ok('a member moves work across the board',
  t.rows($$update public.issues set status_id = t.status('WEB', 'In Progress') where key = 'WEB-2'$$) = 1);
select t.throws('…but doesn''t move it back to the worklog',
  $$update public.issues set place = 'worklog' where key = 'WEB-2'$$, '42501');
select t.throws('…nor between cycles',
  $$update public.issues set cycle_id = t.cycle('WEB', 'upcoming') where key = 'WEB-1'$$, '42501');

select t.login('hina');
update public.issues set place = 'worklog' where key = 'WEB-1';
select t.eq('leaving the cycle takes its sub-tasks along',
  (select string_agg(key || ':' || place || ':' || (cycle_id is null), ',' order by key) from public.issues where key in ('WEB-1', 'WEB-5')),
  'WEB-1:worklog:true,WEB-5:worklog:true');
update public.issues set assignee_id = coalesce(assignee_id, t.pid('sara')), cycle_id = t.cycle('WEB', 'current') where key = 'WEB-1';
select t.eq('…and back in', (select cycle_id from public.issues where key = 'WEB-5'), t.cycle('WEB', 'current'));
select t.eq('history says where it went',
  (select string_agg(field || ':' || coalesce(from_value, '-') || '>' || coalesce(to_value, '-'), ',' order by created_at, field desc)
     from public.issue_events where issue_id = t.issue('WEB-1') and field in ('place', 'cycle')),
  'place:Triage>Worklog,place:Worklog>Cycle,cycle:->Cycle 1,place:Cycle>Worklog,cycle:Cycle 1>-,place:Worklog>Cycle,cycle:->Cycle 1');

-- ---------------- managers name cycles ----------------
update public.cycles set name = 'Launch prep', goal = 'Ship the hero' where id = t.cycle('WEB', 'current');
select t.eq('a manager names a cycle and sets its goal',
  (select name || ':' || goal from public.cycles where id = t.cycle('WEB', 'current')), 'Launch prep:Ship the hero');
update public.cycles set name = '  ' where id = t.cycle('WEB', 'upcoming');
select t.eq('…and clearing the name gives back the number''s', (select name from public.cycles where id = t.cycle('WEB', 'upcoming')), 'Cycle 2');
select t.login('sara');
select t.eq('a member doesn''t', t.rows($$update public.cycles set goal = 'Mine' where id = t.cycle('WEB', 'current')$$), 0::bigint);

-- ---------------- the length ----------------
select t.login('amna');
update public.projects set cycle_weeks = 1 where key = 'WEB';
select t.eq('a new length starts with the upcoming cycle',
  (select end_date - start_date + 1 from public.cycles where id = t.cycle('WEB', 'upcoming')), 7);
select t.eq('…the current one keeps its dates',
  (select end_date - start_date + 1 from public.cycles where id = t.cycle('WEB', 'current')), 14);
select t.throws('cycles run one to eight weeks', $$update public.projects set cycle_weeks = 9 where key = 'WEB'$$, '23514');

-- ---------------- a cycle ends ----------------
select t.login('sara');
update public.issues set status_id = t.status('WEB', 'Done') where key = 'WEB-5';
select t.login('hina');
select t.new_issue('WEB', 'Quick fix', 'Bug', jsonb_build_object('cycle_id', t.cycle('WEB', 'current')));  -- WEB-6
update public.issues set status_id = t.status('WEB', 'Done') where key = 'WEB-6';
select t.superuser();
-- Time passes: the current cycle ended yesterday, the upcoming one began today.
update public.cycles set start_date = current_date - 14, end_date = current_date - 1 where id = t.cycle('WEB', 'current');
update public.cycles set start_date = current_date, end_date = current_date + 6 where id = t.cycle('WEB', 'upcoming');
select t.login('omar');
select public.cycles_sync(t.project('WEB'));
select t.eq('the ended cycle is past, the upcoming current, and there''s a new upcoming',
  (select string_agg(number || ':' || state, ',' order by number) from public.cycles where project_id = t.project('WEB')),
  '1:past,2:current,3:upcoming');
select t.eq('…a week long, the new length',
  (select (start_date - current_date, end_date - start_date + 1)::text from public.cycles where id = t.cycle('WEB', '3')), '(7,7)');
select t.eq('open work rolled into the next cycle (sub-tasks with their parent); finished work stayed',
  (select string_agg(i.key || ':' || c.number, ',' order by i.key) from public.issues i join public.cycles c on c.id = i.cycle_id),
  'WEB-1:2,WEB-4:2,WEB-5:2,WEB-6:1');
select t.eq('the ended cycle knows what it began with and finished',
  (select string_agg(i.key || ':' || ci.committed || ':' || coalesce(ci.completed::text, '-'), ',' order by i.key)
     from public.cycle_issues ci join public.issues i on i.id = ci.issue_id where ci.cycle_id = t.cycle('WEB', '1')),
  'WEB-1:false:false,WEB-5:false:true,WEB-6:false:true');
select t.eq('…and the new one what it starts with, rolled over or planned',
  (select string_agg(i.key || '=' || coalesce(ci.points_at_start::text, '-'), ',' order by i.key)
     from public.cycle_issues ci join public.issues i on i.id = ci.issue_id where ci.cycle_id = t.cycle('WEB', '2')),
  'WEB-1=3.0,WEB-4=1.0,WEB-5=-');

select t.login('hina');
select t.throws('a finished cycle takes no issues',
  $$update public.issues set cycle_id = t.cycle('WEB', '1') where key = 'WEB-2'$$, '23514');
select t.throws('…and can''t be renamed',
  $$update public.cycles set name = 'Old' where id = t.cycle('WEB', '1')$$, '23514');
select t.login('sara');
update public.issues set status_id = t.status('WEB', 'To Do') where key = 'WEB-6';
select t.eq('reopening work from a finished cycle sends it back to the worklog, even by a member',
  (select place || ':' || (cycle_id is null) from public.issues where key = 'WEB-6'), 'worklog:true');

-- ---------------- features turned off ----------------
select t.login('amna');
update public.projects set disabled_features = '{board,cycles}' where key = 'WEB';
select t.login('hina');
select t.throws('nothing goes onto a board that''s off',
  $$update public.issues set place = 'board' where key = 'WEB-6'$$, '23514');
select t.throws('…nor into cycles that are off',
  $$update public.issues set cycle_id = t.cycle('WEB', 'current') where key = 'WEB-2'$$, '23514');
select t.eq('what''s there stays there', (select place from public.issues where key = 'WEB-2'), 'board'::public.issue_place);
select t.superuser();
update public.cycles set start_date = current_date - 7, end_date = current_date - 1 where id = t.cycle('WEB', 'current');
update public.cycles set start_date = current_date, end_date = current_date + 6 where id = t.cycle('WEB', 'upcoming');
select t.login('hina');
select public.cycles_sync(t.project('WEB'));
select t.eq('cycles off: time doesn''t move them on', (select state from public.cycles where number = 2), 'current'::public.cycle_state);
select t.login('amna');
update public.projects set disabled_features = '{}' where key = 'WEB';
select public.cycles_sync_all();
select t.eq('back on, they catch up', (select string_agg(number || ':' || state, ',' order by number) from public.cycles
  where project_id = t.project('WEB') and state <> 'past'), '3:current,4:upcoming');

-- ---------------- the board's columns ----------------
select t.eq('a new project has a column for each status, in order',
  (select string_agg(c.name || '=' || s.name, ',' order by c.position) from public.board_columns c
     join public.project_statuses s on s.column_id = c.id where c.project_id = t.project('OPS')),
  'To Do=To Do,In Progress=In Progress,In Review=In Review,Done=Done');
insert into public.project_statuses (project_id, name, category) values (t.project('WEB'), 'QA', 'in_progress');
select t.eq('a new status gets a column of its own at the end',
  (select c.name || ':' || c.position from public.board_columns c join public.project_statuses s on s.column_id = c.id
    where s.name = 'QA'), 'QA:4');
update public.project_statuses set column_id = (select column_id from public.project_statuses where project_id = t.project('WEB') and name = 'In Review')
 where project_id = t.project('WEB') and name = 'QA';
select t.eq('a column can hold several statuses',
  (select string_agg(s.name, ',' order by s.position) from public.project_statuses s join public.board_columns c on c.id = s.column_id
    where c.project_id = t.project('WEB') and c.name = 'In Review'), 'In Review,QA');
select t.throws('a status sits in its own project''s columns',
  $$update public.project_statuses set column_id = (select id from public.board_columns where project_id = t.project('OPS') limit 1)
     where project_id = t.project('WEB') and name = 'QA'$$, '23514');
delete from public.board_columns where project_id = t.project('WEB') and name = 'QA';
select public.board_columns_reorder(t.project('WEB'),
  (select array_agg(id order by position desc) from public.board_columns where project_id = t.project('WEB')));
select t.eq('an admin reorders the columns',
  (select string_agg(name, ',' order by position) from public.board_columns where project_id = t.project('WEB')),
  'Done,In Review,In Progress,To Do');
update public.board_columns set wip_limit = 3 where project_id = t.project('WEB') and name = 'In Progress';
delete from public.board_columns where project_id = t.project('WEB') and name = 'In Review';
select t.eq('deleting a column takes its statuses off the board',
  (select string_agg(name, ',' order by position) from public.project_statuses where project_id = t.project('WEB') and column_id is null),
  'In Review,QA');
select t.login('sara');
select t.throws('a member can''t reorder the board',
  $$select public.board_columns_reorder(t.project('WEB'), (select array_agg(id) from public.board_columns where project_id = t.project('WEB')))$$,
  '42501');
select t.eq('…nor change a column', t.rows($$update public.board_columns set name = 'Doing' where name = 'In Progress'$$), 0::bigint);
select t.eq('…but reads them, with their limits',
  (select wip_limit from public.board_columns where project_id = t.project('WEB') and name = 'In Progress'), 3);

-- ---------------- releases ----------------
select t.login('sara');
select t.throws('a member doesn''t plan releases',
  $$insert into public.releases (project_id, name, release_date) values (t.project('WEB'), 'v0.9', '2026-11-20')$$, '42501');
select t.login('amna');
insert into public.releases (project_id, name, release_date) values (t.project('WEB'), 'v1.0', '2026-11-20');
select t.throws('a release needs a release date',
  $$insert into public.releases (project_id, name) values (t.project('WEB'), 'v1.1')$$, '23502');
select t.throws('release names are unique in a project, ignoring case',
  $$insert into public.releases (project_id, name, release_date) values (t.project('WEB'), 'V1.0', '2026-11-21')$$, '23505');
update public.issues set release_id = (select id from public.releases where name = 'v1.0') where key = 'WEB-2';
update public.releases set status = 'released' where name = 'v1.0';
select t.ok('releasing stamps the time', (select released_at is not null from public.releases where name = 'v1.0'));
update public.releases set status = 'unreleased' where name = 'v1.0';
select t.ok('…and unreleasing clears it', (select released_at is null from public.releases where name = 'v1.0'));
select t.throws('a release must be in the issue''s project',
  $$insert into public.releases (project_id, name, release_date) values (t.project('OPS'), 'ops-1', '2026-11-20');
    update public.issues set release_id = (select id from public.releases where name = 'ops-1') where key = 'WEB-2'$$,
  '23514');
select t.login('sara');
select t.ok('a member still sets an issue''s release',
  t.rows($$update public.issues set release_id = null where key = 'WEB-2'$$) = 1);
select t.eq('a member can''t delete a release',
  t.rows($$delete from public.releases where name = 'v1.0'$$), 0::bigint);

-- ---------------- members add to the Worklog too ----------------
select t.login('sara');
select t.new_issue('WEB', 'Straight in', 'Task', '{"place": "worklog"}');
select t.eq('a member adds to the Worklog when they say so',
  (select place::text from public.issues where title = 'Straight in'), 'worklog');
select t.throws('…but doesn''t plan it from there',
  $$update public.issues set place = 'board' where title = 'Straight in'$$, '42501');
select t.throws('…nor send it back to Triage',
  $$update public.issues set place = 'triage' where title = 'Straight in'$$, '42501');
select t.throws('…nor add it there closed',
  $$select t.new_issue('WEB', 'x', 'Task', jsonb_build_object('place', 'worklog', 'status_id', t.status('WEB', 'Done')))$$, '42501');
select t.login('omar');
select t.throws('a viewer adds nothing', $$select t.new_issue('WEB', 'x', 'Task', '{"place": "worklog"}')$$, '42501');
