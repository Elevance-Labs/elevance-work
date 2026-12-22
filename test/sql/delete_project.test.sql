-- Deleting a project takes everything in it, sub-tasks included.
select t.login('amna');
select t.new_issue('WEB', 'A story', 'Story');                                                               -- WEB-1
select t.new_issue('WEB', 'A part', 'Sub-task', jsonb_build_object('parent_id', t.issue('WEB-1')));          -- WEB-2
select t.new_issue('WEB', 'Another part', 'Sub-task', jsonb_build_object('parent_id', t.issue('WEB-1')));    -- WEB-3
select t.new_issue('WEB', 'Another story', 'Story');                                                         -- WEB-4
select t.new_issue('WEB', 'Its part', 'Sub-task', jsonb_build_object('parent_id', t.issue('WEB-4')));        -- WEB-5
select t.new_issue('OPS', 'Elsewhere', 'Task');
delete from public.issues where key = 'WEB-1';
select t.eq('deleting an issue takes its sub-tasks',
  (select string_agg(key, ',' order by number) from public.issues where project_id = t.project('WEB')), 'WEB-4,WEB-5');
select t.eq('a project with sub-tasks is deleted', t.rows($$delete from public.projects where key = 'WEB'$$), 1::bigint);
select t.superuser();
select t.eq('…with every issue in it, and no other''s', (select string_agg(key, ',') from public.issues), 'OPS-1');
