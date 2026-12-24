-- The workflow builder: which moves between statuses a project allows, who
-- sets them, and issues held to them once the workflow is restricted.
select t.login('sara');
select t.new_issue('WEB', 'Moving through', 'Task');                    -- WEB-1
select t.login('amna');
update public.issues set assignee_id = coalesce(assignee_id, t.pid('sara')), place = 'board' where key = 'WEB-1';           -- on the Board, To Do
select t.login('sara');
select t.eq('a workflow starts open: any status to any other',
  t.rows($$update public.issues set status_id = t.status('WEB', 'Done') where key = 'WEB-1'$$), 1::bigint);
update public.issues set status_id = t.status('WEB', 'To Do') where key = 'WEB-1';

select t.throws('only a project admin sets the moves',
  $$select public.project_workflow_save(t.project('WEB'), true, '[]')$$, '42501');
select t.throws('…not by writing them',
  $$insert into public.status_transitions values (t.project('WEB'), t.status('WEB', 'To Do'), t.status('WEB', 'Done'))$$, '42501');

select t.login('amna');
select t.throws('a move goes between two different statuses',
  $$select public.project_workflow_save(t.project('WEB'), true,
      jsonb_build_array(jsonb_build_object('from', t.status('WEB', 'To Do'), 'to', t.status('WEB', 'To Do'))))$$, '22023');
select t.throws('…of this project',
  $$select public.project_workflow_save(t.project('WEB'), true,
      jsonb_build_array(jsonb_build_object('from', t.status('WEB', 'To Do'), 'to', t.status('OPS', 'Done'))))$$, '22023');
select public.project_workflow_save(t.project('WEB'), true, jsonb_build_array(
  jsonb_build_object('from', t.status('WEB', 'To Do'), 'to', t.status('WEB', 'In Progress')),
  jsonb_build_object('from', t.status('WEB', 'In Progress'), 'to', t.status('WEB', 'In Review')),
  jsonb_build_object('from', t.status('WEB', 'In Review'), 'to', t.status('WEB', 'Done')),
  jsonb_build_object('from', t.status('WEB', 'In Review'), 'to', t.status('WEB', 'In Progress')),
  jsonb_build_object('from', t.status('WEB', 'In Review'), 'to', t.status('WEB', 'Done'))));
select t.eq('a project admin saves the moves, each once, and restricts the workflow',
  (select count(*) || ':' || bool_and(p.restricted_workflow) from public.status_transitions s join public.projects p on p.id = s.project_id), '4:true');

select t.login('omar');
select t.eq('whoever sees the project reads them', (select count(*) from public.status_transitions), 4::bigint);

select t.login('sara');
select t.throws('a move the workflow doesn''t allow is refused, and says which',
  $$update public.issues set status_id = t.status('WEB', 'Done') where key = 'WEB-1'$$, '23514', 'from To Do to Done');
update public.issues set status_id = t.status('WEB', 'In Progress') where key = 'WEB-1';
update public.issues set status_id = t.status('WEB', 'In Review') where key = 'WEB-1';
update public.issues set status_id = t.status('WEB', 'Done') where key = 'WEB-1';
select t.eq('the moves it allows go through, step by step', (select status_id from public.issues where key = 'WEB-1'), t.status('WEB', 'Done'));
select t.new_issue('WEB', 'Started late', 'Task');                     -- WEB-2
select t.eq('a new issue starts in the first To Do status, as ever', (select status_id from public.issues where key = 'WEB-2'), t.status('WEB', 'To Do'));
select t.ok('…and other changes need no move', t.rows($$update public.issues set title = 'Done and dusted' where key = 'WEB-1'$$) = 1);

select t.login('amna');
select public.project_workflow_save(t.project('WEB'), false, jsonb_build_array(
  jsonb_build_object('from', t.status('WEB', 'To Do'), 'to', t.status('WEB', 'In Progress'))));
select t.login('sara');
select t.eq('opened again, any move goes (the saved moves are kept)',
  t.rows($$update public.issues set status_id = t.status('WEB', 'To Do') where key = 'WEB-1'$$)::text || ':' ||
  (select count(*) from public.status_transitions), '1:1');

select t.login('amna');
delete from public.project_statuses where project_id = t.project('WEB') and name = 'In Progress';
select t.eq('a status''s moves go with it', (select count(*) from public.status_transitions), 0::bigint);
