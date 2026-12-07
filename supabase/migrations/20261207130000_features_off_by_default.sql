-- Two changes to project features:
--
-- * The project Issues tab is gone (the worklog, board and cycles list a
--   project's issues; the workspace Issues page filters by project), so
--   'issues' is no longer a feature: it leaves every project's list and the
--   check.
-- * A new project starts with every feature off: project_create's default
--   for p_disabled_features is now all of them. Its admins turn on what it
--   uses (the create dialog can turn on the Board and Cycles at once).

update public.projects set disabled_features = array_remove(disabled_features, 'issues')
 where 'issues' = any (disabled_features);
alter table public.projects drop constraint projects_disabled_features_check;
alter table public.projects add constraint projects_disabled_features_check check (
  disabled_features <@ array['board', 'cycles', 'timeline', 'calendar', 'tests', 'releases', 'docs']);

-- The only way a project is made: a workspace admin, with the default
-- workflow (a board column for each status), the creator as its admin, and
-- the features it starts without: every one, unless it says.
create or replace function public.project_create(
  p_key text, p_name text, p_visibility public.project_visibility default 'private',
  p_description text default '',
  p_disabled_features text[] default '{board,cycles,timeline,calendar,tests,releases,docs}')
returns public.projects
language plpgsql security definer set search_path = '' as $$
declare
  v_me      uuid := public.current_profile_id();
  v_project public.projects;
begin
  if not public.is_admin() then
    raise exception 'Only a workspace admin can create projects.' using errcode = '42501';
  end if;
  insert into public.projects (key, name, visibility, description, lead_id, created_by, disabled_features)
  values (upper(trim(p_key)), trim(p_name), p_visibility, coalesce(p_description, ''), v_me, v_me,
          coalesce(p_disabled_features, '{}'))
  returning * into v_project;

  insert into public.project_members (project_id, profile_id, role) values (v_project.id, v_me, 'admin');
  -- One at a time, so each gets its own column in order.
  insert into public.project_statuses (project_id, name, category) values (v_project.id, 'To Do', 'todo');
  insert into public.project_statuses (project_id, name, category) values (v_project.id, 'In Progress', 'in_progress');
  insert into public.project_statuses (project_id, name, category) values (v_project.id, 'In Review', 'in_progress');
  insert into public.project_statuses (project_id, name, category) values (v_project.id, 'Done', 'done');
  return v_project;
end;
$$;
