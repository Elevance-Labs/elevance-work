-- The Development tab: a project's pull requests, branches and commits.
--
-- * 'development' is a project feature: its tab, and the Development section
--   on issues. Like every other feature it is off for a new project, and it
--   starts off for the projects there are (GitHub has to be connected first);
--   their admins turn it on in Settings.
-- * issue_dev_links.branch: the branch a pull request merges, so the tab can
--   tell which branches have no pull request yet. Written, like the rest of
--   the table, only by the `github` Edge Function; read with the table.
--
-- The previous build knows neither: it reads the column's rows as before and
-- ignores a feature it has no tab for.

alter table public.projects drop constraint projects_disabled_features_check;
alter table public.projects add constraint projects_disabled_features_check check (
  disabled_features <@ array['board', 'cycles', 'timeline', 'calendar', 'tests', 'development', 'releases', 'docs']);
update public.projects set disabled_features = array_append(disabled_features, 'development')
 where not ('development' = any (disabled_features));

alter table public.issue_dev_links
  add column branch text check (length(branch) between 1 and 300);

-- As it was, with the new feature among those a project starts without.
create or replace function public.project_create(
  p_key text, p_name text, p_visibility public.project_visibility default 'private',
  p_description text default '',
  p_disabled_features text[] default '{board,cycles,timeline,calendar,tests,development,releases,docs}')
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
