-- Elevance Work: people, projects, issues (triage, worklog, board, cycles),
-- releases, comments,
-- attachments (Supabase Storage), web links and linked Google docs, notifications, the shared calendar,
-- todos and their lists, notes, saved filters, test cases and their results,
-- and the hooks that reach Google Chat and Calendar.

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
create type public.app_role as enum ('admin', 'member');
-- A workspace admin is admin of every project; everyone else has the role
-- their membership gives, or viewer on an open project.
create type public.project_role as enum ('admin', 'manager', 'member', 'viewer');
create type public.project_visibility as enum ('private', 'open');
create type public.status_category as enum ('todo', 'in_progress', 'done');
create type public.issue_level as enum ('epic', 'standard', 'subtask');
create type public.issue_priority as enum ('highest', 'high', 'medium', 'low', 'lowest');
create type public.field_kind as enum
  ('text', 'number', 'date', 'select', 'multi_select', 'user', 'url', 'checkbox');
-- Where an issue sits: Triage (proposed), the Worklog (accepted, not yet
-- planned), the Board or a cycle.
create type public.issue_place as enum ('triage', 'worklog', 'board', 'cycle');
create type public.cycle_state as enum ('upcoming', 'current', 'past');
create type public.release_status as enum ('unreleased', 'released', 'archived');
create type public.release_decision as enum ('approved', 'rejected');
create type public.link_kind as enum ('blocks', 'relates', 'duplicates', 'clones');
create type public.doc_type as enum
  ('document', 'spreadsheet', 'presentation', 'form', 'drawing', 'folder', 'file');
create type public.notification_kind as enum
  ('assigned', 'mentioned', 'commented', 'status_changed', 'test', 'list_shared', 'todo_assigned');
create type public.note_color as enum
  ('yellow', 'orange', 'red', 'pink', 'purple', 'blue', 'teal', 'green', 'gray', 'white');
create type public.dev_link_kind as enum ('branch', 'commit', 'pull_request');
create type public.test_status as enum ('pass', 'fail', 'blocked', 'skipped');
-- Who sees a saved filter: its owner, people it names, or whoever can see a
-- project it filters by.
create type public.filter_visibility as enum ('private', 'people', 'projects');

-- ---------------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------------

-- Everyone who may sign in. Added by a workspace admin; bound to a Google
-- account by email on first sign-in. Never deleted, only deactivated, so the
-- history they wrote keeps its names.
create table public.profiles (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid unique references auth.users (id) on delete set null,
  email      text not null unique
             check (email = lower(email) and email like '%@elevancelabs.com'),
  full_name  text not null check (length(trim(full_name)) between 1 and 120),
  title      text check (length(title) <= 120),
  avatar_url text check (avatar_url like 'https://%'),
  app_role   public.app_role not null default 'member',
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- How issues open on a wide screen: over the page, or in a side panel.
  issue_view text not null default 'modal' check (issue_view in ('modal', 'drawer'))
);

create function public.current_profile_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.profiles where user_id = (select auth.uid()) and active;
$$;

-- A Jira import (scripts/jira-import) is writing: on only for a session with
-- nobody signed in (the service role or a direct connection) that set
-- app.importing. The triggers then keep the rows' own numbers, dates and
-- people, write no history or watchers of their own, and tell nobody.
create function public.importing()
returns boolean language sql stable set search_path = '' as $$
  select auth.uid() is null and coalesce(current_setting('app.importing', true), '') = 'on';
$$;

-- Whether an app acts here for the person (ChatGPT, Claude, an API token),
-- rather than the person in el-work: their session names its client. Through
-- one nobody is an admin (is_admin, can_admin_project) and nothing is
-- deleted (the *_delete_not_via_api policies).
create function public.via_api()
returns boolean language sql stable set search_path = '' as $$
  select (auth.jwt() ->> 'client_id') is not null;
$$;

create function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select not public.via_api() and coalesce(
    (select app_role = 'admin' from public.profiles where user_id = (select auth.uid()) and active),
    false);
$$;

-- Called by the app right after Google sign-in. Binds the auth user to the
-- profile with the same email, if it is active, and keeps the Google photo.
-- Returns the profile, or nothing when sign-in must be refused.
create function public.bind_profile()
returns setof public.profiles
language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid := auth.uid();
  v_email  text := lower(auth.jwt() ->> 'email');
  v_avatar text := auth.jwt() -> 'user_metadata' ->> 'avatar_url';
begin
  if v_uid is null or v_email is null
     or v_email not like '%@elevancelabs.com'
     or coalesce(auth.jwt() -> 'app_metadata' ->> 'provider', '') <> 'google' then
    return;
  end if;

  update public.profiles p
     set user_id = v_uid
   where p.email = v_email and p.user_id is null and p.active;

  if v_avatar like 'https://%' then
    update public.profiles p
       set avatar_url = v_avatar
     where p.user_id = v_uid and p.avatar_url is distinct from v_avatar;
  end if;

  return query
    select * from public.profiles p
     where p.user_id = v_uid and p.email = v_email and p.active;
end;
$$;

-- Optional hardening: enable as the "Before User Created" auth hook so that
-- people without an active profile never get an auth user at all.
create function public.hook_before_user_created(event jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(event -> 'user' ->> 'email');
begin
  if v_email is null or v_email not like '%@elevancelabs.com' then
    return jsonb_build_object('error', jsonb_build_object(
      'http_code', 403, 'message', 'Only @elevancelabs.com accounts can sign in.'));
  end if;
  if not exists (select 1 from public.profiles where email = v_email and active) then
    return jsonb_build_object('error', jsonb_build_object(
      'http_code', 403, 'message', 'No active Elevance Work account for this address.'));
  end if;
  return '{}'::jsonb;
end;
$$;

create function public.profiles_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- auth.uid() is null for the SQL editor / service role: no restrictions.
  if auth.uid() is not null and not public.is_admin() then
    if tg_op = 'INSERT' then
      raise exception 'Only a workspace admin can add people.' using errcode = '42501';
    end if;
    if new.app_role is distinct from old.app_role
       or new.email is distinct from old.email
       or new.active is distinct from old.active then
      raise exception 'Only a workspace admin can change a role, an email or access.'
        using errcode = '42501';
    end if;
  end if;
  -- How issues open is each person's own choice, even an admin's to make.
  if auth.uid() is not null and tg_op = 'UPDATE'
     and new.issue_view is distinct from old.issue_view
     and old.id is distinct from public.current_profile_id() then
    raise exception 'Only you choose how your issues open.' using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' then
    -- Never leave the workspace without an admin who can sign in.
    if old.app_role = 'admin' and old.active
       and (new.app_role <> 'admin' or not new.active)
       and not exists (select 1 from public.profiles
                        where app_role = 'admin' and active and id <> old.id) then
      raise exception 'The workspace needs at least one active admin.' using errcode = '23514';
    end if;
    if new.email is distinct from old.email then
      new.user_id := null; -- rebinds on next sign-in with the new email
    end if;
    new.updated_at := now();
  end if;
  new.full_name := trim(new.full_name);
  new.title := nullif(trim(new.title), '');
  return new;
end;
$$;

create trigger profiles_guard
  before insert or update on public.profiles
  for each row execute function public.profiles_guard();

-- ---------------------------------------------------------------------------
-- Projects and their configuration
-- ---------------------------------------------------------------------------
create table public.projects (
  id              uuid primary key default gen_random_uuid(),
  -- Immutable: it is in every issue key and every link people have shared.
  key             text not null unique check (key ~ '^[A-Z][A-Z0-9]{1,9}$'),
  name            text not null check (length(trim(name)) between 1 and 80),
  description     text not null default '' check (length(description) <= 2000),
  visibility      public.project_visibility not null default 'private',
  lead_id         uuid references public.profiles (id) on delete set null,
  color           text not null default '#3f51b5' check (color ~ '^#[0-9a-fA-F]{6}$'),
  issue_counter   integer not null default 0,
  archived_at     timestamptz,
  created_by      uuid references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  -- The parts its admins have turned off (project_create starts with all of
  -- them off). Turning one off only hides it in the app (and stops issues
  -- being moved into it): no data changes.
  disabled_features text[] not null default '{}'
    constraint projects_disabled_features_check check (
      disabled_features <@ array['board', 'cycles', 'timeline', 'calendar', 'tests', 'development', 'releases', 'docs']),
  -- The Summary's widgets, in order; null is the default. Only
  -- the keys' shape is checked: the app ignores keys it doesn't know.
  summary_widgets text[]
    constraint projects_summary_widgets_check check (
      summary_widgets is null
      or cardinality(summary_widgets) = 0
      or (cardinality(summary_widgets) <= 30
          and array_position(summary_widgets, null) is null
          and array_to_string(summary_widgets, ',') ~ '^[a-z_]{1,40}(,[a-z_]{1,40})*$')),
  -- Test cases: their key counter (WEB-T12), and the project's own lists of
  -- types, levels and the environments results are recorded on.
  test_counter      integer not null default 0,
  test_types        text[] not null default '{Functional,UI,Negative,Edge case,Integration}'
                    check (cardinality(test_types) <= 30),
  test_levels       text[] not null default '{Smoke,Sanity,Regression}'
                    check (cardinality(test_levels) <= 30),
  test_environments text[] not null default '{Local,Dev,Staging,Prod}'
                    check (cardinality(test_environments) <= 30),
  -- Test runs' key counter (WEB-R7).
  test_run_counter  integer not null default 0,
  -- How long each cycle runs; a change applies from the upcoming cycle.
  cycle_weeks       smallint not null default 2 check (cycle_weeks between 1 and 8),
  -- Whether issues may only make the moves in status_transitions (else any
  -- status to any other). Set only by project_workflow_save.
  restricted_workflow boolean not null default false
);

create table public.project_members (
  project_id uuid not null references public.projects (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  role       public.project_role not null default 'member',
  added_at   timestamptz not null default now(),
  primary key (project_id, profile_id)
);
create index project_members_profile_idx on public.project_members (profile_id);

-- The board's columns, left to right. Each holds one or more statuses; a
-- status in no column isn't on the board. Board and cycles share them.
create table public.board_columns (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  name       text not null check (length(trim(name)) between 1 and 40),
  -- Moves only through board_columns_reorder.
  position   integer not null,
  wip_limit  integer check (wip_limit > 0)
);
create index board_columns_project_idx on public.board_columns (project_id, position);

-- The labels a project's issues have had, so one no issue has any more is
-- still suggested, until an admin deletes it. Written only by saving an issue
-- (issues_remember_labels); deleted only once unused (project_labels_guard).
create table public.project_labels (
  project_id uuid not null references public.projects (id) on delete cascade,
  name       text not null,
  created_at timestamptz not null default now(),
  primary key (project_id, name)
);

-- A project's workflow: its statuses, in order. Any status can move to any
-- other (a simplified workflow); the category is what reports and
-- "resolved" go by.
create table public.project_statuses (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  name       text not null check (length(trim(name)) between 1 and 40),
  category   public.status_category not null,
  position   integer not null,
  -- Its column on the board; null keeps it off the board.
  column_id  uuid references public.board_columns (id) on delete set null
);
create unique index project_statuses_name_key on public.project_statuses (project_id, lower(name));

-- The moves a project's workflow allows, from one status to another: kept
-- while the workflow is open (any to any), obeyed once it is restricted
-- (projects.restricted_workflow; issues_guard). Written only by
-- project_workflow_save; a status's moves go with it.
create table public.status_transitions (
  project_id     uuid not null references public.projects (id) on delete cascade,
  from_status_id uuid not null references public.project_statuses (id) on delete cascade,
  to_status_id   uuid not null references public.project_statuses (id) on delete cascade,
  primary key (from_status_id, to_status_id),
  check (from_status_id <> to_status_id)
);
create index status_transitions_project_idx on public.status_transitions (project_id);

-- Workspace-wide issue types. The level decides the hierarchy:
-- epic > standard (story, task, bug…) > subtask.
create table public.issue_types (
  id       uuid primary key default gen_random_uuid(),
  name     text not null check (length(trim(name)) between 1 and 40),
  level    public.issue_level not null default 'standard',
  icon     text not null default 'task'
           check (icon in ('epic', 'story', 'task', 'bug', 'subtask', 'spike', 'improvement', 'feature', 'code')),
  color    text not null default '#4bade8' check (color ~ '^#[0-9a-fA-F]{6}$'),
  archived boolean not null default false
);
create unique index issue_types_name_key on public.issue_types (lower(name));

-- A project's custom fields. Values live in issues.custom, keyed by field id,
-- and are checked by issue_custom_clean.
create table public.fields (
  id             uuid primary key default gen_random_uuid(),
  project_id     uuid not null references public.projects (id) on delete cascade,
  name           text not null check (length(trim(name)) between 1 and 60),
  kind           public.field_kind not null,
  options        text[] not null default '{}' check (cardinality(options) <= 100),
  -- null = every issue type.
  issue_type_ids uuid[],
  required       boolean not null default false,
  position       integer not null,
  created_at     timestamptz not null default now()
);
create unique index fields_name_key on public.fields (project_id, lower(name));

-- Where a project's Google Chat messages go. The webhook URL lets anyone
-- holding it post into the space, so only project admins read it.
create table public.project_integrations (
  project_id       uuid primary key references public.projects (id) on delete cascade,
  chat_webhook_url text check (chat_webhook_url ~ '^https://chat\.googleapis\.com/'),
  chat_events      text[] not null
                   default '{issue_created,status_changed,comment_added,cycle_started,cycle_completed,release_released}'
                   check (chat_events <@ array['issue_created', 'status_changed', 'issue_assigned', 'comment_added',
                                               'cycle_started', 'cycle_completed', 'release_released']),
  updated_at       timestamptz not null default now()
);

-- One row: the company-wide Chat space for releases.
create table public.workspace_settings (
  id               boolean primary key default true check (id),
  chat_webhook_url text check (chat_webhook_url ~ '^https://chat\.googleapis\.com/'),
  chat_events      text[] not null default '{release_released}'
                   check (chat_events <@ array['release_released']),
  updated_at       timestamptz not null default now()
);
insert into public.workspace_settings default values;

-- ---------------------------------------------------------------------------
-- Project access (used by RLS)
-- ---------------------------------------------------------------------------

-- A profile's role in a project, or null if they may not see it. An archived
-- project is read-only for everyone but workspace admins.
create function public.role_in_project(p_profile uuid, p_project uuid)
returns public.project_role language sql stable security definer set search_path = '' as $$
  select case
    when pr.app_role = 'admin' then 'admin'::public.project_role
    when p.archived_at is not null and (m.role is not null or p.visibility = 'open') then 'viewer'::public.project_role
    else coalesce(m.role, case when p.visibility = 'open' then 'viewer'::public.project_role end)
  end
  from public.profiles pr
  cross join public.projects p
  left join public.project_members m on m.project_id = p.id and m.profile_id = pr.id
  where pr.id = p_profile and pr.active and p.id = p_project;
$$;

create function public.project_role_of(p_project uuid)
returns public.project_role language sql stable security definer set search_path = '' as $$
  select public.role_in_project(public.current_profile_id(), p_project);
$$;

create function public.can_view_project(p_project uuid)
returns boolean language sql stable set search_path = '' as $$
  select public.project_role_of(p_project) is not null;
$$;

create function public.can_edit_project(p_project uuid)
returns boolean language sql stable set search_path = '' as $$
  select coalesce(public.project_role_of(p_project) in ('admin', 'manager', 'member'), false);
$$;

create function public.can_admin_project(p_project uuid)
returns boolean language sql stable set search_path = '' as $$
  select not public.via_api() and coalesce(public.project_role_of(p_project) = 'admin', false);
$$;

-- Releases, and removing what others made: admins and managers.
create function public.can_manage_project(p_project uuid)
returns boolean language sql stable set search_path = '' as $$
  select coalesce(public.project_role_of(p_project) in ('admin', 'manager'), false);
$$;

-- A list as people mean it: trimmed, inner spaces collapsed, empty entries
-- dropped, each once whatever its case (the first spelling wins), in order.
create function public.clean_list(p_items text[])
returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(v order by n), '{}')
    from (select distinct on (lower(v)) v, n
            from (select regexp_replace(trim(x), '\s+', ' ', 'g') as v, n
                    from unnest(p_items) with ordinality as u(x, n)) s
           where v <> ''
           order by lower(v), n) d;
$$;

create function public.projects_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.key is distinct from old.key then
    raise exception 'A project key never changes.' using errcode = '42501';
  end if;
  -- A new length starts with the upcoming cycle; the current one keeps its dates.
  if new.cycle_weeks <> old.cycle_weeks then
    update public.cycles set end_date = start_date + new.cycle_weeks * 7 - 1
     where project_id = new.id and state = 'upcoming';
  end if;
  new.name := trim(new.name);
  new.test_types := public.clean_list(new.test_types);
  new.test_levels := public.clean_list(new.test_levels);
  new.test_environments := public.clean_list(new.test_environments);
  if exists (select 1 from unnest(new.test_types || new.test_levels || new.test_environments) x where length(x) > 40) then
    raise exception 'Keep each test type, level and environment to 40 characters.' using errcode = '23514';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger projects_guard
  before update on public.projects
  for each row execute function public.projects_guard();

-- The only way a project is made: a workspace admin, with the default
-- workflow (a board column for each status), the creator as its admin, and
-- the features it starts without: every one, unless it says.
create function public.project_create(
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

create function public.project_statuses_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_project uuid := coalesce(new.project_id, old.project_id);
begin
  if tg_op = 'INSERT' then
    select coalesce(max(position), -1) + 1 into new.position
      from public.project_statuses where project_id = new.project_id;
    -- A new status gets a column of its own unless it's put in one.
    if new.column_id is null then
      insert into public.board_columns (project_id, name) values (new.project_id, trim(new.name))
      returning id into new.column_id;
    end if;
  elsif tg_op = 'UPDATE' and new.project_id <> old.project_id then
    raise exception 'A status belongs to one project.' using errcode = '42501';
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.column_id is not null
     and not exists (select 1 from public.board_columns where id = new.column_id and project_id = new.project_id) then
    raise exception 'That column is not on this project''s board.' using errcode = '23514';
  end if;
  -- A workflow always has somewhere to start and somewhere to finish.
  if tg_op in ('UPDATE', 'DELETE') and old.category in ('todo', 'done')
     and (tg_op = 'DELETE' or new.category <> old.category)
     and exists (select 1 from public.projects where id = v_project)
     and not exists (select 1 from public.project_statuses
                      where project_id = v_project and category = old.category and id <> old.id) then
    raise exception 'A project needs at least one % status.',
      case old.category when 'todo' then 'To Do' else 'Done' end using errcode = '23514';
  end if;
  if tg_op = 'DELETE' then
    -- Work waiting in Triage or the Worklog only holds a To Do status behind
    -- the scenes: it takes another, and doesn't stop this one going.
    if old.category = 'todo' and exists (select 1 from public.projects where id = v_project) then
      update public.issues
         set status_id = (select id from public.project_statuses
                           where project_id = v_project and category = 'todo' and id <> old.id order by position limit 1)
       where status_id = old.id and place in ('triage', 'worklog');
    end if;
    return old;
  end if;
  new.name := trim(new.name);
  return new;
end;
$$;

create trigger project_statuses_guard
  before insert or update or delete on public.project_statuses
  for each row execute function public.project_statuses_guard();

-- The workflow's moves, all at once: whether they're the only ones allowed,
-- and which they are (`[{"from": status id, "to": status id}, …]`).
create function public.project_workflow_save(p_project uuid, p_restricted boolean, p_moves jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_admin_project(p_project) then
    raise exception 'Only a project admin can change the workflow.' using errcode = '42501';
  end if;
  if jsonb_typeof(coalesce(p_moves, '[]')) <> 'array' or exists (
       select 1 from jsonb_array_elements(coalesce(p_moves, '[]')) m
        where m ->> 'from' is not distinct from m ->> 'to'
           or not exists (select 1 from public.project_statuses s where s.id::text = m ->> 'from' and s.project_id = p_project)
           or not exists (select 1 from public.project_statuses s where s.id::text = m ->> 'to' and s.project_id = p_project)) then
    raise exception 'Each move goes between two different statuses of this project.' using errcode = '22023';
  end if;
  update public.projects set restricted_workflow = coalesce(p_restricted, false) where id = p_project;
  delete from public.status_transitions where project_id = p_project;
  insert into public.status_transitions (project_id, from_status_id, to_status_id)
  select distinct p_project, (m ->> 'from')::uuid, (m ->> 'to')::uuid
    from jsonb_array_elements(coalesce(p_moves, '[]')) m;
end;
$$;

-- Board order. Takes every status of the project, in the new order.
create function public.project_statuses_reorder(p_project uuid, p_ids uuid[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_admin_project(p_project) then
    raise exception 'Only a project admin can change the workflow.' using errcode = '42501';
  end if;
  if (select array_agg(id order by id) from public.project_statuses where project_id = p_project)
     is distinct from (select array_agg(x order by x) from unnest(p_ids) x) then
    raise exception 'Give every status of the project exactly once.' using errcode = '22023';
  end if;
  update public.project_statuses s
     set position = o.n - 1
    from unnest(p_ids) with ordinality as o(id, n)
   where s.id = o.id;
end;
$$;

create function public.board_columns_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    select coalesce(max(position), -1) + 1 into new.position
      from public.board_columns where project_id = new.project_id;
  elsif new.project_id <> old.project_id then
    raise exception 'A column belongs to one project.' using errcode = '42501';
  end if;
  new.name := trim(new.name);
  return new;
end;
$$;

create trigger board_columns_guard
  before insert or update on public.board_columns
  for each row execute function public.board_columns_guard();

-- Board order. Takes every column of the project, in the new order.
create function public.board_columns_reorder(p_project uuid, p_ids uuid[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_admin_project(p_project) then
    raise exception 'Only a project admin can change the board.' using errcode = '42501';
  end if;
  if (select array_agg(id order by id) from public.board_columns where project_id = p_project)
     is distinct from (select array_agg(x order by x) from unnest(p_ids) x) then
    raise exception 'Give every column of the board exactly once.' using errcode = '22023';
  end if;
  update public.board_columns c
     set position = o.n - 1
    from unnest(p_ids) with ordinality as o(id, n)
   where c.id = o.id;
end;
$$;

create function public.fields_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    select coalesce(max(position), -1) + 1 into new.position
      from public.fields where project_id = new.project_id;
  elsif new.project_id <> old.project_id or new.kind <> old.kind then
    raise exception 'A field''s project and kind never change.' using errcode = '42501';
  end if;
  new.name := trim(new.name);
  select coalesce(array_agg(distinct trim(o)) filter (where trim(o) <> ''), '{}')
    into new.options from unnest(new.options) o;
  if new.kind in ('select', 'multi_select') and cardinality(new.options) = 0 then
    raise exception 'A choice field needs at least one option.' using errcode = '23514';
  end if;
  if new.kind not in ('select', 'multi_select') then
    new.options := '{}';
  end if;
  return new;
end;
$$;

create trigger fields_guard
  before insert or update on public.fields
  for each row execute function public.fields_guard();

create function public.fields_reorder(p_project uuid, p_ids uuid[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_admin_project(p_project) then
    raise exception 'Only a project admin can change fields.' using errcode = '42501';
  end if;
  if (select array_agg(id order by id) from public.fields where project_id = p_project)
     is distinct from (select array_agg(x order by x) from unnest(p_ids) x) then
    raise exception 'Give every field of the project exactly once.' using errcode = '22023';
  end if;
  update public.fields f
     set position = o.n - 1
    from unnest(p_ids) with ordinality as o(id, n)
   where f.id = o.id;
end;
$$;

create function public.issue_types_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.level <> old.level and exists (select 1 from public.issues where type_id = new.id) then
    raise exception 'This type is in use, so its level can''t change.' using errcode = '23514';
  end if;
  new.name := trim(new.name);
  return new;
end;
$$;

create function public.integrations_stamp()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger project_integrations_stamp
  before insert or update on public.project_integrations
  for each row execute function public.integrations_stamp();

create trigger workspace_settings_stamp
  before update on public.workspace_settings
  for each row execute function public.integrations_stamp();

-- ---------------------------------------------------------------------------
-- Cycles and releases
-- ---------------------------------------------------------------------------

-- A project's cycles (as Linear's): back to back, each cycle_weeks long, made
-- and moved on only by cycles_sync. There is always one current and one
-- upcoming; the rest are past. Managers may rename one or set its goal.
create table public.cycles (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null references public.projects (id) on delete cascade,
  number       integer not null,
  name         text not null check (length(trim(name)) between 1 and 80),
  goal         text not null default '' check (length(goal) <= 1000),
  state        public.cycle_state not null,
  start_date   date not null,
  end_date     date not null,
  -- When it became current (what it started with is in cycle_issues), and ended.
  started_at   timestamptz,
  completed_at timestamptz,
  created_at   timestamptz not null default now(),
  unique (project_id, number),
  check (end_date >= start_date)
);
create unique index cycles_one_current on public.cycles (project_id) where state = 'current';
create unique index cycles_one_upcoming on public.cycles (project_id) where state = 'upcoming';

create table public.releases (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid not null references public.projects (id) on delete cascade,
  name            text not null check (length(trim(name)) between 1 and 80),
  -- Internal; `notes` are the release notes, rich text, public one day.
  description     text not null default '' check (length(description) <= 2000),
  start_date      date,
  release_date    date not null,
  status          public.release_status not null default 'unreleased',
  released_at     timestamptz,
  -- Its entry in the shared Google Calendar, kept by calendar-sync.
  google_event_id text,
  created_by      uuid references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now(),
  notes           text not null default '' check (length(notes) <= 100000),
  check (release_date >= start_date)
);
create unique index releases_name_key on public.releases (project_id, lower(name));

-- Who approves a release, and what they decided (null: not yet). Managers
-- add and remove approvers; a decision is made only through release_decide
-- and stands until approval is asked for again.
create table public.release_approvers (
  release_id uuid not null references public.releases (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  decision   public.release_decision,
  comment    text not null default '' check (length(comment) <= 1000),
  decided_at timestamptz,
  added_by   uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (release_id, profile_id)
);
create index release_approvers_profile_idx on public.release_approvers (profile_id);

-- Nothing stands in the way of releasing: every approver approved (or there are none).
create function public.release_cleared(p_release uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.release_approvers
                      where release_id = p_release and decision is distinct from 'approved');
$$;

-- Approved, and so locked: it has approvers and they all approved.
create function public.release_approved(p_release uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.release_approvers where release_id = p_release)
     and public.release_cleared(p_release);
$$;

-- Asking for approval again: every decision on an unreleased release goes back to pending.
create function public.release_approvals_reset(p_release uuid)
returns void language sql security definer set search_path = '' as $$
  update public.release_approvers a
     set decision = null, comment = '', decided_at = null
   where a.release_id = p_release and a.decision is not null
     and exists (select 1 from public.releases r where r.id = p_release and r.status = 'unreleased');
$$;

create function public.release_approvers_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_release public.releases;
begin
  -- Going with its release or its person: nothing to check.
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return old;
  end if;
  select * into v_release from public.releases
   where id = case when tg_op = 'DELETE' then old.release_id else new.release_id end;
  if found and v_release.status <> 'unreleased' then
    raise exception 'Approvers change only until the release is released.' using errcode = '23514';
  end if;
  if tg_op = 'INSERT' then
    if public.release_approved(new.release_id) then
      raise exception 'This release is approved, so it''s locked. Ask for approval again first.' using errcode = '23514';
    end if;
    if public.role_in_project(new.profile_id, v_release.project_id) is null then
      raise exception 'An approver must be an active person who can see this project.' using errcode = '23514';
    end if;
    new.decision := null;
    new.comment := '';
    new.decided_at := null;
    new.added_by := public.current_profile_id();
    new.created_at := now();
    return new;
  end if;
  if old.decision is not null then
    raise exception 'Someone who has decided stays an approver until approval is asked for again.' using errcode = '23514';
  end if;
  return old;
end;
$$;

create trigger release_approvers_guard
  before insert or delete on public.release_approvers
  for each row execute function public.release_approvers_guard();

-- An approver approves or rejects (saying why), once until approval is asked for again.
create function public.release_decide(p_release uuid, p_decision public.release_decision, p_comment text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_release public.releases;
  v_me      uuid := public.current_profile_id();
begin
  select * into v_release from public.releases where id = p_release;
  if not found or not public.can_view_project(v_release.project_id) then
    raise exception 'That release doesn''t exist.' using errcode = '42501';
  end if;
  if v_release.status <> 'unreleased' then
    raise exception 'This release is already released.' using errcode = '23514';
  end if;
  if p_decision is null then
    raise exception 'Approve or reject.' using errcode = '23514';
  end if;
  if p_decision = 'rejected' and trim(coalesce(p_comment, '')) = '' then
    raise exception 'Say why you''re rejecting it.' using errcode = '23514';
  end if;
  update public.release_approvers
     set decision = p_decision, comment = left(trim(coalesce(p_comment, '')), 1000), decided_at = now()
   where release_id = p_release and profile_id = v_me and decision is null;
  if not found then
    if exists (select 1 from public.release_approvers where release_id = p_release and profile_id = v_me) then
      raise exception 'You''ve decided already. It stands until approval is asked for again.' using errcode = '23514';
    end if;
    raise exception 'You aren''t an approver of this release.' using errcode = '42501';
  end if;
end;
$$;

-- A manager asks every approver again (after a rejection, or to change an approved release).
create function public.release_request_approval(p_release uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_release public.releases;
begin
  select * into v_release from public.releases where id = p_release;
  if not found or not public.can_manage_project(v_release.project_id) then
    raise exception 'Only the project''s admins and managers ask for approval.' using errcode = '42501';
  end if;
  if v_release.status <> 'unreleased' then
    raise exception 'This release is already released.' using errcode = '23514';
  end if;
  perform public.release_approvals_reset(p_release);
end;
$$;

create function public.cycles_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.state = 'past' then
    raise exception 'A finished cycle can''t be changed.' using errcode = '23514';
  end if;
  -- Clearing the name gives back the number's.
  new.name := coalesce(nullif(trim(new.name), ''), 'Cycle ' || new.number);
  return new;
end;
$$;

create trigger cycles_guard
  before update on public.cycles
  for each row execute function public.cycles_guard();

create function public.releases_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and public.importing() then
    -- An import keeps who made it and when it was released.
    new.released_at := case when new.status = 'released' then coalesce(new.released_at, now()) end;
  elsif tg_op = 'INSERT' then
    new.created_by := public.current_profile_id();
    new.released_at := case when new.status = 'released' then now() end;
  else
    if new.project_id <> old.project_id then
      raise exception 'A release belongs to one project.' using errcode = '42501';
    end if;
    -- Approved by everyone: locked until approval is asked for again.
    if old.status = 'unreleased' and public.release_approved(old.id)
       and (new.name, new.description, new.notes, new.start_date, new.release_date)
           is distinct from (old.name, old.description, old.notes, old.start_date, old.release_date) then
      raise exception 'This release is approved, so it''s locked. Ask for approval again to change it.' using errcode = '23514';
    end if;
    if new.status = 'released' and old.status <> 'released' and not public.release_cleared(old.id) then
      raise exception 'Every approver must approve this release before it''s released.' using errcode = '23514';
    end if;
    if new.status = 'released' and old.status <> 'released' then
      new.released_at := now();
    elsif new.status = 'unreleased' then
      new.released_at := null;
    end if;
  end if;
  new.name := trim(new.name);
  return new;
end;
$$;

create trigger releases_guard
  before insert or update on public.releases
  for each row execute function public.releases_guard();

-- ---------------------------------------------------------------------------
-- Issues
-- ---------------------------------------------------------------------------
create table public.issues (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null references public.projects (id) on delete cascade,
  -- number and key are set by issues_guard from the project's counter.
  number       integer not null,
  key          text not null unique,
  type_id      uuid not null references public.issue_types (id),
  status_id    uuid not null references public.project_statuses (id),
  title        text not null check (length(title) between 1 and 255),
  -- Rich text (HTML from the editor); sanitised on save and on render.
  description  text not null default '' check (length(description) <= 200000),
  priority     public.issue_priority not null default 'medium',
  -- The owner: the one person answerable for it. (Named before issues had
  -- assignees too: coassignee_ids.)
  assignee_id  uuid references public.profiles (id) on delete set null,
  reporter_id  uuid references public.profiles (id) on delete set null,
  parent_id    uuid references public.issues (id) on delete set null,
  release_id   uuid references public.releases (id) on delete set null,
  story_points numeric(6, 1) check (story_points between 0 and 1000),
  start_date   date,
  due_date     date,
  labels       text[] not null default '{}',
  -- Order on the backlog and within a board column.
  rank         double precision not null,
  custom       jsonb not null default '{}',
  resolved_at  timestamptz,
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  search       tsvector generated always as (
                 to_tsvector('simple', key || ' ' || title || ' ' ||
                   left(regexp_replace(description, '<[^>]*>', ' ', 'g'), 20000))) stored,
  -- A flag: the issue is held up, and why. Null is not flagged; who flagged
  -- it and when are stamped by issues_guard.
  flag_reason  text check (length(flag_reason) <= 2000),
  flagged_by   uuid references public.profiles (id) on delete set null,
  flagged_at   timestamptz,
  -- Where it sits; set by issues_guard when not given (members: Triage).
  -- Only admins and managers move an issue (issues_guard); sub-tasks sit
  -- with their parent. A cycle's issues name the cycle.
  place        public.issue_place not null,
  cycle_id     uuid references public.cycles (id),
  -- How old it is (issues_guard stamps both). Since when it has been on the
  -- Board or in a cycle that had begun: kept through rollovers, cleared when
  -- it's sent back to Triage or the Worklog.
  active_since timestamptz,
  -- Since when it has the status it shows (in Triage or the Worklog: since it waits there).
  status_since timestamptz not null default now(),
  -- The assignees: whoever else works on it, never the owner (issues_guard).
  coassignee_ids uuid[] not null default '{}',
  unique (project_id, number),
  check (due_date >= start_date),
  constraint issues_place_cycle_check check ((place = 'cycle') = (cycle_id is not null))
);
create index issues_project_idx on public.issues (project_id, rank);
create index issues_place_idx on public.issues (project_id, place);
create index issues_cycle_idx on public.issues (cycle_id);
create index issues_assignee_idx on public.issues (assignee_id);
create index issues_coassignees_idx on public.issues using gin (coassignee_ids);
create index issues_parent_idx on public.issues (parent_id);
create index issues_status_idx on public.issues (status_id);
create index issues_release_idx on public.issues (release_id);
create index issues_labels_idx on public.issues using gin (labels);
create index issues_search_idx on public.issues using gin (search);
create index issues_flagged_idx on public.issues (project_id) where flag_reason is not null;

-- The epic an issue is under: its parent, or a sub-task's parent's parent.
-- A computed column (PostgREST) the issue list selects and filters by.
-- Security invoker: the issues policy decides, as for the issue itself.
create function public.epic_id(p_issue public.issues)
returns uuid language sql stable set search_path = '' as $$
  select case t.level when 'epic' then p.id when 'standard' then p.parent_id end
    from public.issues p join public.issue_types t on t.id = p.type_id
   where p.id = p_issue.parent_id;
$$;

create function public.can_view_issue(p_issue uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select public.can_view_project(project_id) from public.issues where id = p_issue), false);
$$;

create function public.can_edit_issue(p_issue uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select public.can_edit_project(project_id) from public.issues where id = p_issue), false);
$$;

-- Keeps only the custom values for the project's fields, checked against
-- each field's kind and options. Unchanged values are kept as they are, so
-- removing an option doesn't make old issues uneditable.
create function public.issue_custom_clean(p_project uuid, p_type uuid, p_new jsonb, p_old jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  f      record;
  k      text;
  v      jsonb;
  s      text;
  ok     boolean;
  result jsonb := '{}';
begin
  for f in select * from public.fields where project_id = p_project order by position loop
    k := f.id::text;
    v := p_new -> k;
    if f.issue_type_ids is not null and not (p_type = any (f.issue_type_ids)) then
      continue;
    end if;
    if v is null or v = 'null'::jsonb or v = '""'::jsonb or v = '[]'::jsonb then
      if f.required and (p_old is null or (p_old ? k)) then
        raise exception '% is required.', f.name using errcode = '23514';
      end if;
      continue;
    end if;
    if p_old is not null and p_old -> k = v then
      result := result || jsonb_build_object(k, v);
      continue;
    end if;
    s := case when jsonb_typeof(v) = 'string' then v #>> '{}' end;
    ok := case f.kind
      when 'text' then s is not null and length(s) <= 5000
      when 'number' then jsonb_typeof(v) = 'number'
      when 'date' then s ~ '^\d{4}-\d{2}-\d{2}$'
      when 'select' then s = any (f.options)
      when 'multi_select' then jsonb_typeof(v) = 'array' and not exists (
        select 1 from jsonb_array_elements(v) e
         where jsonb_typeof(e) <> 'string' or not ((e #>> '{}') = any (f.options)))
      when 'user' then s ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                       and exists (select 1 from public.profiles where id = s::uuid)
      when 'url' then s ~ '^https?://' and length(s) <= 2000
      when 'checkbox' then jsonb_typeof(v) = 'boolean'
    end;
    if f.kind = 'date' and ok then
      begin
        perform s::date;
      exception when others then
        ok := false;
      end;
    end if;
    if not ok then
      raise exception 'That is not a valid value for %.', f.name using errcode = '22023';
    end if;
    result := result || jsonb_build_object(k, v);
  end loop;
  return result;
end;
$$;

create function public.issues_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_project      public.projects;
  v_level        public.issue_level;
  v_parent       public.issues;
  v_parent_level public.issue_level;
  v_category     public.status_category;
  v_old_category public.status_category;
  -- cycles_sync rolling work over, or the service role: not a person's move.
  -- (The setting is unset, so null, in a session that never synced.)
  v_system       boolean := auth.uid() is null or coalesce(current_setting('app.cycle_sync', true), '') = 'on';
  v_reopened     boolean := false;
  -- An import keeps the issue's own number, dates and people.
  v_import       boolean := public.importing();
  -- The project's first To Do status: where work starts once it's planned.
  v_first        uuid;
  -- Was it, and is it now, in Triage or the Worklog (no status of its own)?
  v_waited       boolean := false;
  v_waits        boolean;
  -- Its sub-tasks still open, by key.
  v_open         text;
begin
  if tg_op = 'INSERT' then
    select * into v_project from public.projects where id = new.project_id for update;
    if not found then
      raise exception 'That project does not exist.' using errcode = '23503';
    end if;
    if v_import and new.number is not null then
      update public.projects set issue_counter = greatest(issue_counter, new.number) where id = new.project_id;
    else
      update public.projects set issue_counter = issue_counter + 1
       where id = new.project_id returning issue_counter into new.number;
    end if;
    new.key := v_project.key || '-' || new.number;
    if not v_import then
      new.created_by := public.current_profile_id();
      new.created_at := now();
      new.updated_at := now();
    end if;
    new.reporter_id := coalesce(new.reporter_id, new.created_by);
    if new.rank is null then
      select coalesce(max(rank), 0) + 1024 into new.rank
        from public.issues where project_id = new.project_id;
    end if;
  else
    if new.project_id <> old.project_id or new.number <> old.number or new.key <> old.key
       or new.created_by is distinct from old.created_by or new.created_at <> old.created_at then
      raise exception 'An issue''s project, key and creator never change.' using errcode = '42501';
    end if;
    select * into v_project from public.projects where id = new.project_id;
    select category into v_old_category from public.project_statuses where id = old.status_id;
    v_waited := old.place in ('triage', 'worklog');
  end if;
  select id into v_first from public.project_statuses
   where project_id = new.project_id and category = 'todo' order by position limit 1;
  new.status_id := coalesce(new.status_id, v_first);

  new.title := trim(new.title);
  select coalesce(array_agg(distinct l) filter (where l <> ''), '{}') into new.labels
    from (select left(regexp_replace(lower(trim(x)), '\s+', '-', 'g'), 50) as l from unnest(new.labels) x) t;
  if cardinality(new.labels) > 20 then
    raise exception 'An issue can have at most 20 labels.' using errcode = '23514';
  end if;

  select category into v_category from public.project_statuses
   where id = new.status_id and project_id = new.project_id;
  if not found then
    raise exception 'That status is not part of this project.' using errcode = '23514';
  end if;
  -- A restricted workflow allows only its own moves. (Work waiting in Triage
  -- or the Worklog has no status to move from: see below.)
  if tg_op = 'UPDATE' and new.status_id <> old.status_id and v_project.restricted_workflow and not v_system
     and not (v_waited and (new.place in ('triage', 'worklog') or v_old_category <> 'done'))
     and not exists (select 1 from public.status_transitions
                      where from_status_id = old.status_id and to_status_id = new.status_id) then
    raise exception 'This workflow doesn''t allow moving from % to %.',
      (select name from public.project_statuses where id = old.status_id),
      (select name from public.project_statuses where id = new.status_id) using errcode = '23514';
  end if;

  select level into v_level from public.issue_types
   where id = new.type_id
     and (not archived or (tg_op = 'UPDATE' and new.type_id = old.type_id));
  if not found then
    raise exception 'That issue type is not available.' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' and new.type_id <> old.type_id
     and v_level <> (select level from public.issue_types where id = old.type_id)
     and exists (select 1 from public.issues where parent_id = new.id) then
    raise exception 'Move this issue''s child issues first.' using errcode = '23514';
  end if;

  -- The hierarchy: an epic has no parent, a standard issue may sit under an
  -- epic, a sub-task always sits under a standard issue.
  if new.parent_id is not null then
    select * into v_parent from public.issues where id = new.parent_id;
    if not found or v_parent.project_id <> new.project_id or v_parent.id = new.id then
      raise exception 'The parent must be another issue in this project.' using errcode = '23514';
    end if;
    select level into v_parent_level from public.issue_types where id = v_parent.type_id;
    if v_level = 'epic' then
      raise exception 'An epic can''t have a parent.' using errcode = '23514';
    elsif v_level = 'standard' and v_parent_level <> 'epic' then
      raise exception 'Only an epic can be the parent of this issue.' using errcode = '23514';
    elsif v_level = 'subtask' and v_parent_level <> 'standard' then
      raise exception 'A sub-task''s parent must be a story, task or bug.' using errcode = '23514';
    end if;
  elsif v_level = 'subtask' then
    raise exception 'A sub-task needs a parent.' using errcode = '23514';
  end if;

  -- Where it sits. A sub-task goes where its parent goes. Otherwise anyone
  -- who edits the project adds to Triage (unless they say) or the Worklog;
  -- only admins and managers add to the Board or a cycle, or move an issue
  -- between any of these.
  if v_level = 'subtask' then
    new.place := v_parent.place;
    new.cycle_id := v_parent.cycle_id;
  else
    if tg_op = 'INSERT' and new.place is null then
      new.place := case when v_system or public.can_manage_project(new.project_id) then 'worklog' else 'triage' end;
    end if;
    -- Naming a cycle puts it in that cycle; leaving cycles drops the cycle.
    if new.cycle_id is not null and new.place <> 'cycle'
       and (tg_op = 'INSERT' or new.cycle_id is distinct from old.cycle_id) then
      new.place := 'cycle';
    elsif new.place <> 'cycle' then
      new.cycle_id := null;
    end if;
    -- Reopened from a finished cycle: back to the Worklog to be planned again.
    if tg_op = 'UPDATE' and v_old_category = 'done' and v_category <> 'done'
       and new.place = 'cycle' and new.cycle_id is not distinct from old.cycle_id
       and exists (select 1 from public.cycles where id = new.cycle_id and state = 'past') then
      new.place := 'worklog';
      new.cycle_id := null;
      v_reopened := true;
    end if;
    if new.place = 'cycle' and new.cycle_id is null then
      raise exception 'Say which cycle it goes into.' using errcode = '23514';
    end if;
    if v_level = 'epic' and new.place not in ('triage', 'worklog') then
      raise exception 'An epic stays in the worklog; plan its issues instead.' using errcode = '23514';
    end if;
    if not v_system and not v_reopened
       and ((tg_op = 'INSERT' and new.place not in ('triage', 'worklog'))
            or (tg_op = 'UPDATE' and (new.place, new.cycle_id) is distinct from (old.place, old.cycle_id)))
       and not public.can_manage_project(new.project_id) then
      raise exception 'Only the project''s admins and managers move issues out of Triage or plan them.'
        using errcode = '42501';
    end if;
  end if;

  -- Open work in Triage or the Worklog has no status of its own: where it
  -- waits is its status, and it takes the first To Do status when it goes to
  -- the Board or a cycle. (status_id holds a To Do status meanwhile, shown
  -- nowhere.) Its one way out without being planned is to be closed, in the
  -- Worklog, by an admin or manager; they reopen it too.
  v_waits := new.place in ('triage', 'worklog');
  if v_waits then
    if v_category = 'done' then
      if not v_system and (tg_op = 'INSERT' or (v_waited and v_old_category <> 'done')) then
        if new.place = 'triage' then
          raise exception 'Accept it from Triage before closing it.' using errcode = '23514';
        elsif not public.can_manage_project(new.project_id) then
          raise exception 'Only the project''s admins and managers close work in the Worklog.' using errcode = '42501';
        end if;
      end if;
    else
      if tg_op = 'UPDATE' and v_waited and not v_system then
        if v_old_category = 'done' and not public.can_manage_project(new.project_id) then
          raise exception 'Only the project''s admins and managers reopen work in the Worklog.' using errcode = '42501';
        elsif v_old_category <> 'done' and new.status_id <> old.status_id and v_category <> 'todo' then
          raise exception 'Work in % has no status. Move it to the Board or a cycle first.',
            public.issue_place_label(new.place) using errcode = '23514';
        end if;
      end if;
      if tg_op = 'INSERT' or not v_waited or v_old_category = 'done' or v_category <> 'todo' then
        new.status_id := v_first;
        v_category := 'todo';
      end if;
    end if;
  elsif v_waited and v_old_category <> 'done' then
    if new.status_id = old.status_id then
      new.status_id := v_first;
      v_category := 'todo';
    elsif v_project.restricted_workflow and not v_system and new.status_id <> v_first
       and not exists (select 1 from public.status_transitions
                        where from_status_id = v_first and to_status_id = new.status_id) then
      raise exception 'This workflow doesn''t allow moving from % to %.',
        (select name from public.project_statuses where id = v_first),
        (select name from public.project_statuses where id = new.status_id) using errcode = '23514';
    end if;
  end if;

  if new.place = 'board' and (tg_op = 'INSERT' or new.place is distinct from old.place)
     and 'board' = any (v_project.disabled_features) then
    raise exception 'This project''s board is turned off.' using errcode = '23514';
  end if;
  if new.cycle_id is not null and (tg_op = 'INSERT' or new.cycle_id is distinct from old.cycle_id)
     and v_level <> 'subtask' then
    if 'cycles' = any (v_project.disabled_features) then
      raise exception 'This project''s cycles are turned off.' using errcode = '23514';
    end if;
    -- An import may file finished work in the cycle it was done in.
    if not exists (select 1 from public.cycles
                    where id = new.cycle_id and project_id = new.project_id and (state <> 'past' or v_import)) then
      raise exception 'That cycle is finished or not in this project.' using errcode = '23514';
    end if;
  end if;

  if new.release_id is not null and (tg_op = 'INSERT' or new.release_id is distinct from old.release_id)
     and not exists (select 1 from public.releases where id = new.release_id and project_id = new.project_id) then
    raise exception 'That release is not in this project.' using errcode = '23514';
  end if;

  -- An import keeps who did the work, even someone who has since left.
  if new.assignee_id is not null and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id)
     and not v_import
     and coalesce(public.role_in_project(new.assignee_id, new.project_id) in ('admin', 'manager', 'member'), false) = false then
    raise exception 'Only a member of this project can be assigned.' using errcode = '23514';
  end if;
  -- Work on the Board or in a cycle has an owner: nothing goes there without
  -- one, or loses it there. A sub-task that has none takes its parent's.
  -- (What was there without one before this rule stays until it's moved.)
  if new.assignee_id is null and not v_waits and not v_system
     and (tg_op = 'INSERT' or old.assignee_id is not null
          or (new.place, new.cycle_id) is distinct from (old.place, old.cycle_id)) then
    if v_level = 'subtask' and (tg_op = 'INSERT' or old.assignee_id is null) then
      new.assignee_id := v_parent.assignee_id;
    end if;
    if new.assignee_id is null then
      raise exception 'An issue on the Board or in a cycle needs an owner.' using errcode = '23514';
    end if;
  end if;
  -- The assignees: each once, in the order they were added, never the owner
  -- (made the owner, an assignee stops being one). Whoever was already on it stays.
  select coalesce(array_agg(x order by at), '{}') into new.coassignee_ids
    from (select u.x, min(u.n) as at from unnest(new.coassignee_ids) with ordinality u(x, n)
           where u.x is not null and u.x is distinct from new.assignee_id group by u.x) p;
  if cardinality(new.coassignee_ids) > 20 then
    raise exception 'An issue can have at most 20 assignees.' using errcode = '23514';
  end if;
  if not v_import and exists (
       select 1 from unnest(new.coassignee_ids) x
        where (tg_op = 'INSERT' or not x = any (old.coassignee_ids))
          and coalesce(public.role_in_project(x, new.project_id) in ('admin', 'manager', 'member'), false) = false) then
    raise exception 'Only a member of this project can be assigned.' using errcode = '23514';
  end if;

  new.custom := public.issue_custom_clean(new.project_id, new.type_id, coalesce(new.custom, '{}'),
                                          case when tg_op = 'UPDATE' then old.custom end);

  -- A flag always says why. Flagging stamps who and when; changing the
  -- reason keeps them; removing the flag clears them.
  new.flag_reason := trim(new.flag_reason);
  if new.flag_reason = '' then
    raise exception 'Say why this issue is flagged.' using errcode = '23514';
  end if;
  if new.flag_reason is null then
    new.flagged_by := null;
    new.flagged_at := null;
  elsif tg_op = 'INSERT' or old.flag_reason is null then
    new.flagged_by := public.current_profile_id();
    new.flagged_at := now();
  else
    new.flagged_by := old.flagged_by;
    new.flagged_at := old.flagged_at;
  end if;

  -- Nothing held up or half done is closed: its flag goes first (the same save
  -- may take it off), and its sub-tasks are closed. An epic's issues aren't
  -- sub-tasks. What was closed before this rule stays closed.
  if tg_op = 'UPDATE' and v_category = 'done' and v_old_category <> 'done' and not v_system then
    select string_agg(c.key, ', ' order by c.number) into v_open
      from public.issues c
      join public.issue_types t on t.id = c.type_id
      join public.project_statuses s on s.id = c.status_id
     where c.parent_id = new.id and t.level = 'subtask' and s.category <> 'done';
    if new.flag_reason is not null or v_open is not null then
      raise exception '% can''t be closed yet: %.', new.key, concat_ws(' and ',
        case when new.flag_reason is not null then 'remove its flag' end,
        'close its open sub-tasks (' || v_open || ')') using errcode = '23514';
    end if;
  end if;

  if v_category = 'done' then
    new.resolved_at := case when tg_op = 'UPDATE' and old.resolved_at is not null then old.resolved_at
                            when v_import and new.resolved_at is not null then new.resolved_at
                            else now() end;
  else
    new.resolved_at := null;
  end if;

  -- How long it has had the status it shows: its own, or the place where it
  -- waits without one. An import brings its own (issue_ages_from_history).
  if not v_import then
    if tg_op = 'INSERT' then
      new.status_since := now();
      new.active_since := null;
    else
      new.status_since := case
        when case when v_waits and v_category <> 'done' then new.place::text else new.status_id::text end
           = case when v_waited and v_old_category <> 'done' then old.place::text else old.status_id::text end
        then old.status_since else now() end;
      new.active_since := old.active_since;
    end if;
  end if;
  -- Its age counts from when it's on the Board or in a cycle that has begun
  -- (cycles_sync touches what waited in an upcoming one), and is gone once
  -- it's sent back to Triage or the Worklog.
  if v_waits then
    new.active_since := null;
  elsif new.active_since is null
     and (new.place = 'board' or exists (select 1 from public.cycles where id = new.cycle_id and state <> 'upcoming')) then
    new.active_since := now();
  end if;

  -- Reordering alone isn't an update anyone needs to hear about.
  if tg_op = 'UPDATE' and (new.type_id, new.status_id, new.title, new.description, new.priority, new.assignee_id,
                           new.reporter_id, new.parent_id, new.place, new.cycle_id, new.release_id, new.story_points,
                           new.start_date, new.due_date, new.labels, new.custom, new.flag_reason, new.coassignee_ids)
      is distinct from (old.type_id, old.status_id, old.title, old.description, old.priority, old.assignee_id,
                        old.reporter_id, old.parent_id, old.place, old.cycle_id, old.release_id, old.story_points,
                        old.start_date, old.due_date, old.labels, old.custom, old.flag_reason, old.coassignee_ids) then
    new.updated_at := now();
  elsif tg_op = 'UPDATE' then
    new.updated_at := old.updated_at;
  end if;
  return new;
end;
$$;

create trigger issues_guard
  before insert or update on public.issues
  for each row execute function public.issues_guard();

-- Deleting a standard issue deletes its sub-tasks; children of an epic stay
-- (their parent is cleared by the foreign key).
create function public.issues_delete_subtasks()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Its project is going, and takes every issue itself: deleting some of them
  -- from here too would fail the whole delete.
  if not exists (select 1 from public.projects where id = old.project_id) then
    return old;
  end if;
  delete from public.issues c
   using public.issue_types t
   where c.parent_id = old.id and t.id = c.type_id and t.level = 'subtask';
  return old;
end;
$$;

create trigger issues_delete_subtasks
  before delete on public.issues
  for each row execute function public.issues_delete_subtasks();

-- An approval covers the issues a release had: adding one or taking one
-- away asks for it again.
create function public.issues_release_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.release_id is not null then
    perform public.release_approvals_reset(old.release_id);
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.release_id is not null then
    perform public.release_approvals_reset(new.release_id);
  end if;
  return null;
end;
$$;

create trigger issues_release_added_or_removed
  after insert or delete on public.issues
  for each row execute function public.issues_release_changed();

create trigger issues_release_moved
  after update of release_id on public.issues
  for each row when (old.release_id is distinct from new.release_id)
  execute function public.issues_release_changed();

create trigger issue_types_guard
  before update on public.issue_types
  for each row execute function public.issue_types_guard();

-- Recompute resolved_at when a status changes category.
create function public.project_statuses_recategorise()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.category <> old.category then
    update public.issues set resolved_at = null where status_id = new.id;
  end if;
  return null;
end;
$$;

create trigger project_statuses_recategorise
  after update on public.project_statuses
  for each row execute function public.project_statuses_recategorise();

-- Renumber a project's ranks when two neighbours get too close to fit
-- another issue between them.
create function public.project_rerank(p_project uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_edit_project(p_project) then
    raise exception 'You can''t reorder this project.' using errcode = '42501';
  end if;
  update public.issues i
     set rank = o.n * 1024
    from (select id, row_number() over (order by rank, number) as n
            from public.issues where project_id = p_project) o
   where i.id = o.id;
end;
$$;

-- What happened to an issue, field by field. Written only by triggers; the
-- names are copied in so the activity reads the same after a rename.
create table public.issue_events (
  id         uuid primary key default gen_random_uuid(),
  issue_id   uuid not null references public.issues (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  actor_id   uuid references public.profiles (id) on delete set null,
  field      text not null,
  from_value text,
  to_value   text,
  from_id    uuid,
  to_id      uuid,
  created_at timestamptz not null default now()
);
create index issue_events_issue_idx on public.issue_events (issue_id, created_at);
create index issue_events_project_idx on public.issue_events (project_id, created_at);

-- Committed and completed work per cycle, written by cycles_sync when a
-- cycle becomes current and when it ends: what the velocity chart and the
-- cycle report read.
create table public.cycle_issues (
  cycle_id        uuid not null references public.cycles (id) on delete cascade,
  issue_id        uuid not null references public.issues (id) on delete cascade,
  committed       boolean not null default false,
  points_at_start numeric(6, 1),
  points_at_end   numeric(6, 1),
  completed       boolean,
  primary key (cycle_id, issue_id)
);

create table public.issue_links (
  id         uuid primary key default gen_random_uuid(),
  -- source <kind> target, e.g. ABC-1 blocks ABC-2.
  source_id  uuid not null references public.issues (id) on delete cascade,
  target_id  uuid not null references public.issues (id) on delete cascade,
  kind       public.link_kind not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (source_id, target_id, kind),
  check (source_id <> target_id)
);
create index issue_links_target_idx on public.issue_links (target_id);

-- The branches, commits and pull requests on GitHub that name an issue's key,
-- one row per thing, per issue. Written only by the `github` Edge Function
-- (service role) from the organisation's webhook; clients only read.
create table public.issue_dev_links (
  id          uuid primary key default gen_random_uuid(),
  issue_id    uuid not null references public.issues (id) on delete cascade,
  kind        public.dev_link_kind not null,
  -- owner/name, as GitHub writes it.
  repo        text not null check (length(repo) between 1 and 200),
  -- What it is within the repo: the branch's name, the commit's sha, the pull request's number.
  ref         text not null check (length(ref) between 1 and 300),
  -- The pull request's title, or the first line of the commit message.
  title       text not null default '',
  url         text not null check (url like 'https://%'),
  -- Pull requests only.
  state       text check (state in ('open', 'draft', 'merged', 'closed')),
  -- A GitHub login or commit author: not one of our people.
  author      text,
  happened_at timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  -- Pull requests only: the branch it merges, when that is in the same repo.
  branch      text check (length(branch) between 1 and 300),
  unique (issue_id, kind, repo, ref)
);

create table public.issue_watchers (
  issue_id   uuid not null references public.issues (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  primary key (issue_id, profile_id)
);
create index issue_watchers_profile_idx on public.issue_watchers (profile_id);

create table public.comments (
  id         uuid primary key default gen_random_uuid(),
  issue_id   uuid not null references public.issues (id) on delete cascade,
  author_id  uuid references public.profiles (id) on delete set null,
  -- Rich text (HTML from the editor); sanitised on save and on render.
  body       text not null check (length(body) between 1 and 100000),
  created_at timestamptz not null default now(),
  edited_at  timestamptz,
  -- The comment this one replies to, on the same issue and not a reply itself
  -- (comments_guard). Deleting that one leaves its replies as comments.
  parent_id  uuid,
  -- For parent_id and attachments.comment_id: they name a comment on their own issue.
  constraint comments_id_issue_key unique (id, issue_id),
  constraint comments_parent_fkey foreign key (parent_id, issue_id)
    references public.comments (id, issue_id) on delete set null (parent_id)
);
create index comments_issue_idx on public.comments (issue_id, created_at);
create index comments_parent_idx on public.comments (parent_id) where parent_id is not null;

-- A thumbs up or down on a comment: one per person per comment, goes with it.
-- comment_reactions_guard stamps who and the comment's issue (for the policies).
create table public.comment_reactions (
  comment_id uuid not null,
  issue_id   uuid not null,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  kind       text not null check (kind in ('up', 'down')),
  created_at timestamptz not null default now(),
  primary key (comment_id, profile_id),
  constraint comment_reactions_comment_fkey foreign key (comment_id, issue_id)
    references public.comments (id, issue_id) on delete cascade
);
create index comment_reactions_issue_idx on public.comment_reactions (issue_id);

-- An issue's files: objects in the private `attachments` storage bucket at
-- `<issue id>/<random>/<name>` (storage_path), written by the app after the
-- upload; attachments_guard stamps the uploader and takes size and type from
-- the object. Files from before (Google Drive) keep only their link
-- (web_view_link). A file added with a comment names it; deleting the comment
-- leaves the file on the issue, just no longer with the comment.
create table public.attachments (
  id             uuid primary key default gen_random_uuid(),
  issue_id       uuid not null references public.issues (id) on delete cascade,
  file_name      text not null,
  mime_type      text not null,
  size_bytes     bigint not null,
  web_view_link  text,
  uploaded_by    uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now(),
  comment_id     uuid,
  storage_path   text unique,
  constraint attachments_comment_fkey foreign key (comment_id, issue_id)
    references public.comments (id, issue_id) on delete set null (comment_id),
  constraint attachments_where_check check (storage_path is not null or web_view_link is not null)
);
create index attachments_issue_idx on public.attachments (issue_id);
create index attachments_comment_idx on public.attachments (comment_id) where comment_id is not null;

-- Links to Google Docs, Sheets, Slides and Drive files, added by anyone who
-- can edit the project (the files stay Google's).
create table public.documents (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references public.projects (id) on delete cascade,
  issue_id      uuid references public.issues (id) on delete set null,
  title         text not null check (length(trim(title)) between 1 and 200),
  url           text not null check (url ~ '^https://(docs|drive|sheets|slides|forms)\.google\.com/'),
  doc_type      public.doc_type not null default 'file',
  created_by    uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now()
);
create index documents_project_idx on public.documents (project_id);
create index documents_issue_idx on public.documents (issue_id);

-- Web links on an issue: any page's address, an optional title, and the site's
-- icon as a small data: image. The app gets a suggested title and the icon
-- from the `link-preview` Edge Function, which reads the page.
create table public.issue_web_links (
  id         uuid primary key default gen_random_uuid(),
  issue_id   uuid not null references public.issues (id) on delete cascade,
  url        text not null check (length(url) <= 2048 and url ~ '^https?://[^\s]+$'),
  title      text check (length(title) between 1 and 200),
  icon       text check (length(icon) <= 90000
                         and icon ~ '^data:image/(png|gif|jpeg|webp|x-icon|svg\+xml);base64,[A-Za-z0-9+/]+=*$'),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index issue_web_links_issue_idx on public.issue_web_links (issue_id);

create table public.saved_filters (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references public.profiles (id) on delete cascade,
  name       text not null check (length(trim(name)) between 1 and 80),
  -- The filter bar's state, read by lib/filters.ts.
  query      jsonb not null check (jsonb_typeof(query) = 'object'),
  -- "Not private", kept by saved_filters_stamp for the previous build only.
  shared     boolean not null default false,
  created_at timestamptz not null default now(),
  visibility public.filter_visibility not null default 'private',
  -- Who sees a 'people' one; and the projects a 'projects' one filters by
  -- (from the query, never the client's to set).
  shared_with uuid[] not null default '{}',
  project_ids uuid[] not null default '{}'
);

-- Saved filters each person pins to the navigation, under Issues: any they
-- can read; private to them. An unshared filter's pin stays, but the
-- filter is no longer readable, so the app drops it.
create table public.saved_filter_pins (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  filter_id  uuid not null references public.saved_filters (id) on delete cascade,
  position   double precision not null default extract(epoch from now()),
  created_at timestamptz not null default now(),
  primary key (profile_id, filter_id)
);
create index saved_filter_pins_filter_idx on public.saved_filter_pins (filter_id);

-- Filters saved from a project's Worklog, Board and Cycles: one set per
-- project, usable on all three. A shared one is for everyone who sees the
-- project, a private one only for whoever saved it.
create table public.project_filters (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  name       text not null check (length(trim(name)) between 1 and 80),
  -- The Filter button's fields, as the address says them (lib/boardFilter).
  query      jsonb not null check (jsonb_typeof(query) = 'object'),
  shared     boolean not null default true,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index project_filters_project_idx on public.project_filters (project_id);

-- ---------------------------------------------------------------------------
-- Todos and calendars
-- ---------------------------------------------------------------------------

-- Todo lists. A list is its owner's, and the people's they share it with:
-- they see all of it, work on all of it and add people; only the owner
-- renames or deletes it, or takes people off. The Inbox is not a row: it is every todo of
-- yours on no list.
create table public.todo_lists (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references public.profiles (id) on delete cascade,
  name        text not null check (length(trim(name)) between 1 and 60),
  color       text not null default '#5c6bc0' check (color ~ '^#[0-9a-fA-F]{6}$'),
  position    double precision not null default extract(epoch from now()),
  created_at  timestamptz not null default now(),
  -- Everyone else on it: active people, each once, never the owner
  -- (todo_lists_stamp). They leave through todo_list_leave.
  shared_with uuid[] not null default '{}',
  unique (id, owner_id)
);
create unique index todo_lists_owner_name_key on public.todo_lists (owner_id, lower(name));

-- On one list for everybody on it, or in its owner's Inbox. The owner is
-- whoever added it, and always on its list (todos_guard). Tied to an issue,
-- or just to a project (an issue's todo is in the issue's project).
create table public.todos (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references public.profiles (id) on delete cascade,
  title       text not null check (length(trim(title)) between 1 and 300),
  notes       text not null default '' check (length(notes) <= 5000),
  due_on      date,
  done_at     timestamptz,
  issue_id    uuid references public.issues (id) on delete set null,
  position    double precision not null default extract(epoch from now()),
  created_at  timestamptz not null default now(),
  -- Always empty: kept for the previous build. To be dropped.
  shared_with uuid[] not null default '{}',
  project_id  uuid references public.projects (id) on delete set null,
  list_id     uuid references public.todo_lists (id) on delete set null,
  -- Someone on its list.
  assignee_id uuid references public.profiles (id) on delete set null
);
create index todos_owner_idx on public.todos (owner_id);
create index todos_project_idx on public.todos (project_id);
create index todos_list_idx on public.todos (list_id);

-- A copy of todos.list_id (todos_copy_place), for the previous build, which
-- reads where a todo sits from here. To be dropped.
create table public.todo_places (
  todo_id    uuid not null references public.todos (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  list_id    uuid not null,
  primary key (todo_id, profile_id),
  foreign key (list_id, profile_id) references public.todo_lists (id, owner_id) on delete cascade
);
create index todo_places_list_idx on public.todo_places (list_id);

-- Your own Google Calendar: the google-calendar function's encrypted refresh
-- token per person. No client reads or writes it (service role only).
create table public.calendar_connections (
  profile_id    uuid primary key references public.profiles (id) on delete cascade,
  -- The Google account (its primary calendar id), which matches the profile's email.
  google_email  text not null,
  -- AES-GCM ciphertext, keyed by the function secret GOOGLE_TOKEN_KEY.
  refresh_token text not null,
  connected_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Notes
-- ---------------------------------------------------------------------------

-- Each person's own labels; names unique per person, ignoring case.
create table public.note_labels (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references public.profiles (id) on delete cascade,
  name       text not null check (length(trim(name)) between 1 and 40),
  created_at timestamptz not null default now()
);
create unique index note_labels_owner_name_key on public.note_labels (owner_id, lower(name));

-- Sticky notes, private to their owner (even from admins). A project's page
-- shows your notes on it; pinned ones are on your dashboard. A meeting (from
-- your own Google Calendar, which the app never stores) has at most one note
-- of yours: its Google event id, with its title and day copied in to show.
-- A note is archived before it can be deleted.
create table public.notes (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references public.profiles (id) on delete cascade,
  title      text not null default '' check (length(title) <= 200),
  body       text not null default '' check (length(body) <= 20000),
  color      public.note_color not null default 'yellow',
  -- The owner's note_labels (notes_guard keeps only theirs).
  label_ids  uuid[] not null default '{}',
  project_id uuid references public.projects (id) on delete set null,
  created_at timestamptz not null default now(),
  -- Last time its title or text changed.
  updated_at timestamptz not null default now(),
  pinned        boolean not null default false,
  -- A Google Calendar event (one occurrence of a repeating one has its own id).
  meeting_id    text check (length(meeting_id) between 1 and 1024),
  meeting_title text check (length(meeting_title) <= 300),
  meeting_on    date,
  -- Put away: off every list but the archive, never pinned; only an
  -- archived note can be deleted (notes_delete).
  archived_at   timestamptz,
  check (length(trim(title)) > 0 or length(trim(body)) > 0),
  constraint notes_meeting_check check (meeting_id is not null or (meeting_title is null and meeting_on is null))
);
create index notes_owner_idx on public.notes (owner_id, updated_at desc);
create index notes_project_idx on public.notes (project_id);
create unique index notes_meeting_key on public.notes (owner_id, meeting_id);

-- ---------------------------------------------------------------------------
-- Test cases
-- ---------------------------------------------------------------------------

-- A project's end-to-end test cases (WEB-T12), usually each written for one
-- issue and kept after it is done, and their results: a person's pass, fail,
-- blocked or skipped, on one of the project's environments, with why for a
-- failure. Results are only added (or taken back by whoever recorded them);
-- the latest is copied onto its case. Those who edit the project write;
-- viewers read.
create table public.test_cases (
  id               uuid primary key default gen_random_uuid(),
  project_id       uuid not null references public.projects (id) on delete cascade,
  -- number and key (WEB-T12) are set by test_cases_guard from the project's counter.
  number           integer not null,
  key              text not null unique,
  -- The issue it was written for; the case stays when the issue goes.
  issue_id         uuid references public.issues (id) on delete set null,
  title            text not null check (length(title) between 1 and 500),
  -- Plain text, as typed or pasted from a sheet.
  description      text not null default '' check (length(description) <= 10000),
  expected         text not null default '' check (length(expected) <= 10000),
  -- One of the project's test_types / test_levels, spelt as the project does.
  type             text,
  level            text,
  -- Impacted areas.
  areas            text[] not null default '{}',
  -- Order in the sheet.
  rank             double precision not null,
  -- The latest result, kept by test_results_after_write.
  last_status      public.test_status,
  last_reason      text,
  last_environment text,
  last_recorded_by uuid references public.profiles (id) on delete set null,
  last_recorded_at timestamptz,
  created_by       uuid references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  updated_by       uuid references public.profiles (id) on delete set null,
  -- The Playwright test that automates it: a project spans several repos.
  script_repo      text check (length(script_repo) between 1 and 200),
  script_path      text check (length(script_path) between 1 and 500),
  script_title     text check (length(script_title) <= 500),
  automated_at     timestamptz,
  -- Why the latest change was made, when the API said (copied into the history).
  change_reason    text check (length(change_reason) <= 1000),
  unique (project_id, number)
);
create index test_cases_project_idx on public.test_cases (project_id, rank);
create index test_cases_issue_idx on public.test_cases (issue_id);

-- One run of a project's tests (WEB-R7) on one environment, by someone on
-- their machine (local) or in the cloud; written only by the api function, counts kept
-- by test_results_after_write.
create table public.test_runs (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  -- number and key (WEB-R7) are set by test_runs_guard from the project's counter.
  number      integer not null,
  key         text not null unique,
  -- One of the project's test_environments, spelt as the project does.
  environment text not null,
  -- Someone's run on their own machine, or the cloud's (CI).
  mode        text not null check (mode in ('local', 'cloud')),
  run_by      uuid references public.profiles (id) on delete set null,
  repo        text check (length(repo) between 1 and 200),
  branch      text check (length(branch) between 1 and 300),
  commit_sha  text check (commit_sha ~ '^[0-9a-f]{7,40}$'),
  ci_url      text check (ci_url ~ '^https://' and length(ci_url) <= 2000),
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  -- Kept by test_results_after_write.
  total       integer not null default 0,
  passed      integer not null default 0,
  failed      integer not null default 0,
  blocked     integer not null default 0,
  skipped     integer not null default 0,
  flaky       integer not null default 0,
  unique (project_id, number)
);
create index test_runs_project_idx on public.test_runs (project_id, started_at desc);

-- A case's history: made, then each field's change, from the app or the API.
create table public.test_case_events (
  id         uuid primary key default gen_random_uuid(),
  case_id    uuid not null references public.test_cases (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  actor_id   uuid references public.profiles (id) on delete set null,
  -- Changed in the app, or through the api function (an AI tool, a reporter, CI).
  via        text not null check (via in ('app', 'api')),
  field      text not null,
  from_value text,
  to_value   text,
  reason     text,
  created_at timestamptz not null default clock_timestamp()
);
create index test_case_events_case_idx on public.test_case_events (case_id, created_at);

create table public.test_results (
  id          uuid primary key default gen_random_uuid(),
  case_id     uuid not null references public.test_cases (id) on delete cascade,
  -- The case's project, copied in by test_results_guard (for RLS).
  project_id  uuid not null references public.projects (id) on delete cascade,
  status      public.test_status not null,
  reason      text not null default '' check (length(reason) <= 5000),
  environment text,
  -- 'manual': recorded in the app; 'automated': by a test run.
  source      text not null default 'manual' check (source in ('manual', 'automated')),
  recorded_by uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  -- A run's result (null: recorded in the app), and what the run saw.
  run_id      uuid references public.test_runs (id) on delete cascade,
  duration_ms integer check (duration_ms >= 0),
  error       text check (length(error) <= 5000),
  artifact_url text check (artifact_url ~ '^https://' and length(artifact_url) <= 2000),
  attempts    integer not null default 1 check (attempts between 1 and 20),
  flaky       boolean not null default false
);
create index test_results_case_idx on public.test_results (case_id, created_at desc);
create index test_results_project_idx on public.test_results (project_id, created_at desc);
create index test_results_run_idx on public.test_results (run_id);

-- The value as the project spells it in `p_list`, or an error naming `p_what`.
create function public.test_list_value(p_value text, p_list text[], p_what text)
returns text language plpgsql immutable set search_path = '' as $$
declare
  v text;
begin
  select x into v from unnest(p_list) x where lower(x) = lower(trim(p_value)) limit 1;
  if v is null then
    raise exception '"%" isn''t one of this project''s %.', trim(p_value), p_what using errcode = '23514';
  end if;
  return v;
end;
$$;

create function public.test_cases_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_project public.projects;
  v_api     boolean := auth.uid() is null;
begin
  if tg_op = 'INSERT' then
    select * into v_project from public.projects where id = new.project_id for update;
    if not found then
      raise exception 'That project does not exist.' using errcode = '23503';
    end if;
    update public.projects set test_counter = test_counter + 1
     where id = new.project_id returning test_counter into new.number;
    new.key := v_project.key || '-T' || new.number;
    -- The signed-in person; the api function names its caller.
    new.created_by := coalesce(public.current_profile_id(), case when v_api then new.created_by end);
    new.updated_by := new.created_by;
    new.created_at := now();
    new.updated_at := now();
    new.last_status := null;
    new.last_reason := null;
    new.last_environment := null;
    new.last_recorded_by := null;
    new.last_recorded_at := null;
    if new.rank is null then
      select coalesce(max(rank), 0) + 1024 into new.rank from public.test_cases where project_id = new.project_id;
    end if;
  else
    if new.project_id <> old.project_id or new.number <> old.number or new.key <> old.key
       or new.created_by is distinct from old.created_by or new.created_at <> old.created_at then
      raise exception 'A test case''s project, key and creator never change.' using errcode = '42501';
    end if;
    select * into v_project from public.projects where id = new.project_id;
  end if;
  -- Only the API gives a reason; a change in the app has none.
  if not v_api then
    new.change_reason := null;
  end if;
  new.change_reason := nullif(trim(new.change_reason), '');

  new.title := regexp_replace(trim(new.title), '\s+', ' ', 'g');
  if new.title = '' then
    raise exception 'A test case needs a summary.' using errcode = '23514';
  end if;
  new.description := btrim(new.description, E' \t\r\n');
  new.expected := btrim(new.expected, E' \t\r\n');

  new.areas := public.clean_list(new.areas);
  if cardinality(new.areas) > 20 or exists (select 1 from unnest(new.areas) a where length(a) > 60) then
    raise exception 'A test case has at most 20 impacted areas, of up to 60 characters each.' using errcode = '23514';
  end if;

  -- Checked against the project's lists when set or changed: a value the
  -- lists have since dropped stays on the cases that have it.
  new.type := nullif(trim(new.type), '');
  if new.type is not null and (tg_op = 'INSERT' or new.type is distinct from old.type) then
    new.type := public.test_list_value(new.type, v_project.test_types, 'test types');
  end if;
  new.level := nullif(trim(new.level), '');
  if new.level is not null and (tg_op = 'INSERT' or new.level is distinct from old.level) then
    new.level := public.test_list_value(new.level, v_project.test_levels, 'test levels');
  end if;

  if new.issue_id is not null and (tg_op = 'INSERT' or new.issue_id is distinct from old.issue_id)
     and not exists (select 1 from public.issues where id = new.issue_id and project_id = new.project_id) then
    raise exception 'A test case''s issue must be in its project.' using errcode = '23514';
  end if;

  -- Reordering, a new result or a script link isn't an edit.
  if tg_op = 'UPDATE' then
    if (new.issue_id, new.title, new.description, new.expected, new.type, new.level, new.areas)
       is distinct from (old.issue_id, old.title, old.description, old.expected, old.type, old.level, old.areas) then
      new.updated_at := now();
      new.updated_by := coalesce(public.current_profile_id(), case when v_api then new.updated_by end);
    else
      new.updated_at := old.updated_at;
      -- The api function names whoever linked a script; anything else keeps the last editor.
      new.updated_by := case when v_api and new.updated_by is not null then new.updated_by else old.updated_by end;
    end if;
  end if;
  return new;
end;
$$;

create trigger test_cases_guard
  before insert or update on public.test_cases
  for each row execute function public.test_cases_guard();

create function public.test_results_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_project uuid;
  v_run     public.test_runs;
begin
  select project_id into v_project from public.test_cases where id = new.case_id;
  if not found then
    raise exception 'That test case does not exist.' using errcode = '23503';
  end if;
  new.project_id := v_project;
  -- The signed-in person; the api function names its caller.
  new.recorded_by := coalesce(public.current_profile_id(), case when auth.uid() is null then new.recorded_by end);
  -- The clock, not the transaction's start: results recorded together keep their order.
  new.created_at := clock_timestamp();
  new.reason := btrim(coalesce(new.reason, ''), E' \t\r\n');
  if new.status in ('fail', 'blocked') and new.reason = '' then
    raise exception 'Say why it %.', case new.status when 'fail' then 'failed' else 'is blocked' end using errcode = '23514';
  end if;
  if new.run_id is not null then
    select * into v_run from public.test_runs where id = new.run_id;
    if not found or v_run.project_id <> v_project then
      raise exception 'That run is not in this test case''s project.' using errcode = '23514';
    end if;
    if v_run.finished_at is not null then
      raise exception 'Run % is finished.', v_run.key using errcode = '23514';
    end if;
    -- A run's results are on its environment.
    new.environment := v_run.environment;
  else
    new.environment := nullif(trim(new.environment), '');
    if new.environment is not null and auth.uid() is not null then
      new.environment := public.test_list_value(new.environment,
        (select test_environments from public.projects where id = v_project), 'environments');
    end if;
  end if;
  return new;
end;
$$;

create trigger test_results_guard
  before insert on public.test_results
  for each row execute function public.test_results_guard();

-- The case shows its latest result.
create function public.test_results_after_write()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_case uuid := coalesce(new.case_id, old.case_id);
  v_run  uuid := coalesce(new.run_id, old.run_id);
begin
  update public.test_cases c
     set (last_status, last_reason, last_environment, last_recorded_by, last_recorded_at) =
         (select r.status, r.reason, r.environment, r.recorded_by, r.created_at
            from public.test_results r where r.case_id = v_case
           order by r.created_at desc, r.id desc limit 1)
   where c.id = v_case;
  if v_run is not null then
    update public.test_runs u
       set (total, passed, failed, blocked, skipped, flaky) =
           (select count(*), count(*) filter (where r.status = 'pass'), count(*) filter (where r.status = 'fail'),
                   count(*) filter (where r.status = 'blocked'), count(*) filter (where r.status = 'skipped'),
                   count(*) filter (where r.flaky)
              from public.test_results r where r.run_id = v_run)
     where u.id = v_run;
  end if;
  return null;
end;
$$;

create trigger test_results_after_write
  after insert or delete on public.test_results
  for each row execute function public.test_results_after_write();

create function public.test_runs_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_project public.projects;
begin
  if tg_op = 'INSERT' then
    select * into v_project from public.projects where id = new.project_id for update;
    if not found then
      raise exception 'That project does not exist.' using errcode = '23503';
    end if;
    update public.projects set test_run_counter = test_run_counter + 1
     where id = new.project_id returning test_run_counter into new.number;
    new.key := v_project.key || '-R' || new.number;
    new.started_at := now();
    new.environment := public.test_list_value(new.environment, v_project.test_environments, 'environments');
    new.run_by := coalesce(public.current_profile_id(), case when auth.uid() is null then new.run_by end);
    if new.mode = 'local' and new.run_by is null then
      raise exception 'A local run is somebody''s.' using errcode = '23514';
    end if;
    new.total := 0;
    new.passed := 0;
    new.failed := 0;
    new.blocked := 0;
    new.skipped := 0;
    new.flaky := 0;
  elsif (new.project_id, new.number, new.key, new.environment, new.mode, new.started_at)
        is distinct from (old.project_id, old.number, old.key, old.environment, old.mode, old.started_at)
        or new.run_by is distinct from old.run_by then
    raise exception 'A run''s project, key, environment, mode and runner never change.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger test_runs_guard
  before insert or update on public.test_runs
  for each row execute function public.test_runs_guard();

-- A case's history: made, then each field that changed.
create function public.test_cases_after_write()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_via   text := case when auth.uid() is null then 'api' else 'app' end;
  v_actor uuid := coalesce(public.current_profile_id(), new.updated_by);
  v_key   text;
begin
  if tg_op = 'INSERT' then
    insert into public.test_case_events (case_id, project_id, actor_id, via, field, to_value, reason)
    values (new.id, new.project_id, v_actor, v_via, 'created', new.title, new.change_reason);
    return null;
  end if;
  insert into public.test_case_events (case_id, project_id, actor_id, via, field, from_value, to_value, reason)
  select new.id, new.project_id, v_actor, v_via, f.field, f.from_value, f.to_value, new.change_reason
    from (values
      ('title', old.title, new.title),
      ('description', old.description, new.description),
      ('expected', old.expected, new.expected),
      ('type', old.type, new.type),
      ('level', old.level, new.level),
      ('areas', array_to_string(old.areas, ', '), array_to_string(new.areas, ', ')),
      ('issue', (select key from public.issues where id = old.issue_id), (select key from public.issues where id = new.issue_id)),
      ('script', concat_ws(' › ', old.script_repo, old.script_path, old.script_title),
                 concat_ws(' › ', new.script_repo, new.script_path, new.script_title))
    ) as f(field, from_value, to_value)
   where f.from_value is distinct from f.to_value;
  return null;
end;
$$;

create trigger test_cases_after_write
  after insert or update on public.test_cases
  for each row execute function public.test_cases_after_write();

-- API tokens, for the api function: a person's own (acts as them: `read` and
-- `write` for everything they reach, `tests:*` for tests only, optionally one
-- project's), or a project's CI token (its admins'; a member's rights to its tests).
-- Only a hash is kept; the token is shown once.
create table public.api_tokens (
  id           uuid primary key default gen_random_uuid(),
  -- A person's token acts as them; a CI token (no person) for its project.
  profile_id   uuid references public.profiles (id) on delete cascade,
  -- A person's token limited to one project, or a CI token's project.
  project_id   uuid references public.projects (id) on delete cascade,
  name         text not null check (length(trim(name)) between 1 and 80),
  -- The first characters, to tell tokens apart; never enough to use.
  prefix       text not null,
  token_hash   text not null unique,
  scopes       text[] not null default '{tests:read,tests:write}'
               check (cardinality(scopes) > 0 and scopes <@ array['read', 'write', 'tests:read', 'tests:write']),
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz,
  last_used_at timestamptz,
  revoked_at   timestamptz,
  check (profile_id is not null or project_id is not null),
  -- A token for one project (a CI token always is) reaches only its tests.
  constraint api_tokens_project_check check (project_id is null or not scopes && array['read', 'write'])
);
create index api_tokens_profile_idx on public.api_tokens (profile_id);
create index api_tokens_project_idx on public.api_tokens (project_id);

-- A new token, shown once: yours (optionally for one project you can see),
-- or a project's CI token (its admins). Returns its id, the token and prefix.
create function public.api_token_create(
  p_name text, p_project uuid default null, p_ci boolean default false,
  p_scopes text[] default '{tests:read,tests:write}', p_days integer default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_me    uuid := public.current_profile_id();
  v_token text;
  v_id    uuid;
begin
  if v_me is null or public.via_api() then
    raise exception 'Sign in to Elevance Work to make a token.' using errcode = '42501';
  end if;
  if p_ci then
    if p_project is null or not public.can_admin_project(p_project) then
      raise exception 'Only a project admin can make its CI tokens.' using errcode = '42501';
    end if;
  elsif p_project is not null and not public.can_view_project(p_project) then
    raise exception 'You can''t make a token for that project.' using errcode = '42501';
  end if;
  if p_project is not null and p_scopes && array['read', 'write'] then
    raise exception 'A token for one project reaches only its tests.' using errcode = '22023';
  end if;
  if p_days is not null and p_days not between 1 and 366 then
    raise exception 'A token lasts from 1 to 366 days, or until revoked.' using errcode = '22023';
  end if;
  -- 64 hex characters from two random UUIDs (244 random bits).
  v_token := 'elw_' || encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8')), 'hex');
  insert into public.api_tokens (profile_id, project_id, name, prefix, token_hash, scopes, created_by, expires_at)
  values (case when p_ci then null else v_me end, p_project, trim(p_name), left(v_token, 12),
          encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), p_scopes, v_me,
          case when p_days is not null then now() + make_interval(days => p_days) end)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'token', v_token, 'prefix', left(v_token, 12));
end;
$$;

-- Revoked for good: your own, or a CI token of a project you administer.
create function public.api_token_revoke(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.api_tokens t set revoked_at = coalesce(t.revoked_at, now())
   where t.id = p_id
     and (t.profile_id = public.current_profile_id()
          or (t.profile_id is null and public.can_admin_project(t.project_id)));
  if not found then
    raise exception 'That token isn''t yours to revoke.' using errcode = '42501';
  end if;
end;
$$;

-- For the api function (service role): the token, if it may be used now, and
-- the auth user it acts as.
create function public.api_token_use(p_token text)
returns table (id uuid, profile_id uuid, user_id uuid, project_id uuid, scopes text[])
language plpgsql security definer set search_path = '' as $$
declare
  v      public.api_tokens;
  v_user uuid;
begin
  select * into v from public.api_tokens t
   where t.token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
     and t.revoked_at is null and (t.expires_at is null or t.expires_at > now());
  if not found then
    return;
  end if;
  if v.profile_id is not null then
    select p.user_id into v_user from public.profiles p where p.id = v.profile_id and p.active;
    if not found then
      return;
    end if;
  end if;
  if v.last_used_at is null or v.last_used_at < now() - interval '1 minute' then
    update public.api_tokens t set last_used_at = now() where t.id = v.id;
  end if;
  return query select v.id, v.profile_id, v_user, v.project_id, v.scopes;
end;
$$;

-- For the api function (service role): what a token may do in a project. A
-- person's is their own role there (role_in_project); a CI token is a member
-- of its own project (a viewer once it is archived) and nothing elsewhere.
create function public.api_token_role(p_token uuid, p_project uuid)
returns public.project_role language sql stable security definer set search_path = '' as $$
  select case
    when t.project_id is not null and t.project_id <> p_project then null
    when t.profile_id is not null then public.role_in_project(t.profile_id, p_project)
    when p.archived_at is not null then 'viewer'::public.project_role
    else 'member'::public.project_role
  end
  from public.api_tokens t
  join public.projects p on p.id = p_project
  where t.id = p_token;
$$;

-- Renumber a project's test case order when two neighbours get too close.
create function public.test_cases_rerank(p_project uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_edit_project(p_project) then
    raise exception 'You can''t reorder this project''s test cases.' using errcode = '42501';
  end if;
  update public.test_cases c
     set rank = o.n * 1024
    from (select id, row_number() over (order by rank, number) as n
            from public.test_cases where project_id = p_project) o
   where c.id = o.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------------
create table public.notifications (
  id           uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  actor_id     uuid references public.profiles (id) on delete set null,
  kind         public.notification_kind not null,
  issue_id     uuid references public.issues (id) on delete cascade,
  comment_id   uuid references public.comments (id) on delete cascade,
  -- e.g. the new status's name; the list's or todo's, for one about those.
  detail       text,
  read_at      timestamptz,
  created_at   timestamptz not null default now(),
  -- A list shared with you, or the todo on it assigned to you.
  list_id      uuid references public.todo_lists (id) on delete cascade,
  todo_id      uuid references public.todos (id) on delete cascade
);
create index notifications_recipient_idx on public.notifications (recipient_id, created_at desc);

-- The devices someone turned notifications on for (Web Push). Written only
-- through save_push_subscription(); the owner reads and removes their own,
-- never the keys. Dropped when they are deactivated.
create table public.push_subscriptions (
  id           uuid primary key default gen_random_uuid(),
  profile_id   uuid not null references public.profiles (id) on delete cascade,
  -- The push service's address for this browser on this device. Unique: one
  -- device, one owner.
  endpoint     text not null unique check (endpoint ~ '^https://' and length(endpoint) < 2048),
  -- The browser's public key and auth secret (base64url) that each payload is
  -- encrypted to (RFC 8291). Only push-send reads them.
  p256dh       text not null check (length(p256dh) between 80 and 100),
  auth         text not null check (length(auth) between 16 and 32),
  -- "Chrome on Android": how a person tells their devices apart.
  device       text,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz
);
create index push_subscriptions_profile_idx on public.push_subscriptions (profile_id);

-- The notifications one save causes: one per person, in a single statement,
-- so notifications_push makes one call to push-send for the save however many
-- people it reaches. Someone with several reasons gets the first of: assigned,
-- mentioned, status changed, commented. `p_detail` is the status the save moved
-- the issue to, if it did, on every row, so "assigned" can also say where it
-- went. Skipped: nobody, whoever caused it, someone inactive, someone who
-- can't see the issue.
create function public.notify_people(
  p_recipients uuid[], p_kinds public.notification_kind[], p_issue uuid,
  p_comment uuid default null, p_detail text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_actor   uuid := public.current_profile_id();
  v_project uuid := (select project_id from public.issues where id = p_issue);
begin
  if coalesce(cardinality(p_recipients), 0) = 0 or public.importing() then
    return;
  end if;
  insert into public.notifications (recipient_id, actor_id, kind, issue_id, comment_id, detail)
  select distinct on (t.r) t.r, v_actor, t.k, p_issue, p_comment, p_detail
    from unnest(p_recipients, p_kinds) as t(r, k)
    join public.profiles p on p.id = t.r and p.active
   where t.r is distinct from v_actor
     and t.k is not null
     and public.role_in_project(t.r, v_project) is not null
   order by t.r, case t.k when 'assigned' then 1 when 'mentioned' then 2 when 'status_changed' then 3 else 4 end;
end;
$$;

-- The same for todos: a list shared with people, or a todo on it assigned.
-- Skipped: whoever caused it, and someone inactive.
create function public.notify_todo_people(
  p_recipients uuid[], p_kind public.notification_kind, p_list uuid, p_todo uuid, p_detail text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := public.current_profile_id();
begin
  if public.importing() then
    return;
  end if;
  insert into public.notifications (recipient_id, actor_id, kind, list_id, todo_id, detail)
  select p.id, v_actor, p_kind, p_list, p_todo, p_detail
    from public.profiles p
   where p.id = any (p_recipients) and p.active and p.id is distinct from v_actor;
end;
$$;

-- The people @mentioned in editor HTML (TipTap mention spans).
create function public.mentioned_ids(p_html text)
returns uuid[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct m[1]::uuid), '{}')
    from regexp_matches(coalesce(p_html, ''),
      '<span[^>]*\sdata-id="([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})"', 'g') as m;
$$;

-- ---------------------------------------------------------------------------
-- Google: Chat and Calendar, through Edge Functions
-- ---------------------------------------------------------------------------

-- Queues one call to an Edge Function through pg_net. The base URL and the
-- shared secret are read from Vault (see README, "Google Workspace"); until
-- both exist this is a no-op, which is right for a local or preview
-- database. Never raises: a Chat line is never worth a failed write.
create function public.call_function(p_name text, p_body jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_base   text;
  v_secret text;
begin
  select decrypted_secret into v_base from vault.decrypted_secrets where name = 'functions_url' limit 1;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'functions_secret' limit 1;
  -- An import calls nothing: no Chat, no pushes, no calendar.
  if v_base is null or v_secret is null or public.importing() then
    return;
  end if;
  perform net.http_post(
    url     := rtrim(v_base, '/') || '/' || p_name,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-functions-secret', v_secret),
    body    := p_body);
exception when others then
  return;
end;
$$;

-- A project event for its Chat space, if it has one and wants this event.
create function public.chat_notify(p_project uuid, p_event text, p_body jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.importing() and exists (select 1 from public.project_integrations
              where project_id = p_project and chat_webhook_url is not null and p_event = any (chat_events)) then
    perform public.call_function('notify-chat', p_body || jsonb_build_object('event', p_event));
  end if;
end;
$$;

-- A company-wide event for the workspace's Chat space.
create function public.workspace_chat_notify(p_event text, p_body jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.importing() and exists (select 1 from public.workspace_settings
              where chat_webhook_url is not null and p_event = any (chat_events)) then
    perform public.call_function('notify-chat', p_body || jsonb_build_object('event', p_event, 'workspace', true));
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Notifications on devices (Web Push), through the push-send function
-- ---------------------------------------------------------------------------

-- Turning this device on (`p_refresh_only` false) makes it the caller's, even
-- if somebody else turned it on before: a shared machine must not carry the
-- last person's notifications to the next.
--
-- Checking it (`p_refresh_only` true, whenever the app looks) never registers
-- anything. If the device is the caller's its keys are refreshed; if it is
-- somebody else's, that registration ends (they are no longer the one using
-- this browser); if there is none (removed on another device, or dropped by
-- push-send as gone) it stays gone.
--
-- Returns whether this device now gets the caller's notifications: what the
-- app shows as on or off.
create function public.save_push_subscription(
  p_endpoint text, p_p256dh text, p_auth text, p_device text default null,
  p_refresh_only boolean default false)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_me    uuid := public.current_profile_id();
  v_owner uuid;
begin
  -- An app acting for you (via_api) doesn't get your notifications sent anywhere.
  if v_me is null or public.via_api() then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;

  if p_refresh_only then
    select profile_id into v_owner from public.push_subscriptions where endpoint = p_endpoint;
    if v_owner is null then
      return false;
    end if;
    if v_owner <> v_me then
      delete from public.push_subscriptions where endpoint = p_endpoint;
      return false;
    end if;
    update public.push_subscriptions
       set p256dh = p_p256dh, auth = p_auth, device = coalesce(left(p_device, 80), device)
     where endpoint = p_endpoint;
    return true;
  end if;

  insert into public.push_subscriptions (profile_id, endpoint, p256dh, auth, device)
  values (v_me, p_endpoint, p_p256dh, p_auth, left(p_device, 80))
  on conflict (endpoint) do update
    set profile_id = excluded.profile_id, p256dh = excluded.p256dh, auth = excluded.auth,
        device = excluded.device, created_at = now(), last_used_at = null;
  return true;
end;
$$;

-- The one notification a person can cause directly, to themselves: proves the
-- whole path (row, trigger, push-send, the device).
create function public.send_test_notification()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := public.current_profile_id();
begin
  if v_me is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  insert into public.notifications (recipient_id, kind) values (v_me, 'test');
end;
$$;

-- One call to push-send per statement that writes notifications, with the
-- new rows' ids; push-send reads everything else itself.
create function public.notifications_push()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_ids uuid[];
begin
  select array_agg(id) into v_ids from inserted;
  if v_ids is not null then
    perform public.call_function('push-send', jsonb_build_object('notification_ids', to_jsonb(v_ids)));
  end if;
  return null;
end;
$$;

create trigger notifications_push
  after insert on public.notifications
  referencing new table as inserted
  for each statement execute function public.notifications_push();

-- ---------------------------------------------------------------------------
-- After-write triggers: history, watchers, notifications, Chat, Calendar
-- ---------------------------------------------------------------------------
create function public.log_issue_event(
  p_issue uuid, p_project uuid, p_field text, p_from text, p_to text,
  p_from_id uuid default null, p_to_id uuid default null)
returns void language sql security definer set search_path = '' as $$
  insert into public.issue_events (issue_id, project_id, actor_id, field, from_value, to_value, from_id, to_id)
  values (p_issue, p_project, public.current_profile_id(), p_field, p_from, p_to, p_from_id, p_to_id);
$$;

-- A custom field's value in words, as history shows it: a person's name,
-- choices joined, a tick as Yes or No, long text cut short. null: no value.
create function public.custom_value_label(p_kind public.field_kind, p_value jsonb)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when p_kind = 'checkbox' then case when p_value = 'true'::jsonb then 'Yes' else 'No' end
    when p_value is null or p_value = 'null'::jsonb then null
    when p_kind = 'user' then
      coalesce((select full_name from public.profiles where id::text = p_value #>> '{}'), 'Someone')
    when p_kind = 'multi_select' and jsonb_typeof(p_value) = 'array' then
      (select string_agg(x, ', ' order by n) from jsonb_array_elements_text(p_value) with ordinality u(x, n))
    when length(p_value #>> '{}') > 300 then left(p_value #>> '{}', 300) || '…'
    else p_value #>> '{}'
  end;
$$;

-- A place in words, as history shows it.
create function public.issue_place_label(p_place public.issue_place)
returns text language sql immutable set search_path = '' as $$
  select case p_place when 'triage' then 'Triage' when 'worklog' then 'Worklog'
                      when 'board' then 'Board' else 'Cycle' end;
$$;

-- An issue's status in words: its own, or where it waits (open work in
-- Triage or the Worklog has none).
create function public.issue_status_label(p_place public.issue_place, p_status uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case when p_place in ('triage', 'worklog') and category <> 'done' then public.issue_place_label(p_place) else name end
    from public.project_statuses where id = p_status;
$$;

-- Works out issues' ages (active_since, status_since) from their history,
-- for issues that came with one: run once for those older than the columns,
-- and after an import. One project's, or everyone's.
create function public.issue_ages_from_history(p_project uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_importing text := coalesce(current_setting('app.importing', true), '');
begin
  -- Import mode: issues_guard takes the dates given, and nobody is told.
  perform set_config('app.importing', 'on', true);
  with mine as (
    select i.*, s.category from public.issues i join public.project_statuses s on s.id = i.status_id
     where p_project is null or i.project_id = p_project
  ), cycle_moves as (
    select e.issue_id, e.from_id, e.to_id, e.created_at,
           row_number() over w as n, lead(e.created_at) over w as next_at
      from public.issue_events e join mine i on i.id = e.issue_id
     where e.field = 'cycle'
    window w as (partition by e.issue_id order by e.created_at, e.id)
  ), cycle_stays as (
    select issue_id, to_id as cycle_id, created_at as came, next_at as went from cycle_moves
    union all
    -- The one it was made in: what its first move left, or where it still is.
    select i.id, case when m.issue_id is null then i.cycle_id else m.from_id end, i.created_at, m.created_at
      from mine i left join cycle_moves m on m.issue_id = i.id and m.n = 1
  ), active as (
    -- In a cycle once it had begun (the company's day, as in cycles_sync).
    select t.issue_id, t.came, greatest(t.came, c.start_date::timestamp at time zone 'Asia/Karachi') as at
      from cycle_stays t join public.cycles c on c.id = t.cycle_id
     where c.state <> 'upcoming'
       and (t.went is null or t.went > c.start_date::timestamp at time zone 'Asia/Karachi')
    union all
    select e.issue_id, e.created_at, e.created_at from public.issue_events e join mine i on i.id = e.issue_id
     where e.field = 'place' and e.to_value = 'Board'
    union all
    -- Made on the Board.
    select i.id, i.created_at, i.created_at
      from mine i left join lateral (
        select e.from_value from public.issue_events e
         where e.issue_id = i.id and e.field = 'place' order by e.created_at, e.id limit 1) f on true
     where coalesce(f.from_value, public.issue_place_label(i.place)) = 'Board'
  ), backs as (
    -- Last sent back to wait. (An import's history says so only by the cycle it left.)
    select i.id as issue_id, max(e.created_at) as at
      from mine i join public.issue_events e on e.issue_id = i.id
     where (e.field = 'place' and e.to_value in ('Triage', 'Worklog'))
        or (e.field = 'cycle' and e.to_id is null and not exists (
              select 1 from public.issue_events b
               where b.issue_id = i.id and b.field = 'place' and b.created_at = e.created_at and b.to_value = 'Board'))
     group by i.id
  ), firsts as (
    -- What came before that doesn't count.
    select a.issue_id, min(a.at) as at
      from active a left join backs b on b.issue_id = a.issue_id
     where b.at is null or a.came > b.at
     group by a.issue_id
  ), since as (
    select i.id, max(e.created_at) as at
      from mine i join public.issue_events e on e.issue_id = i.id
     where case
       -- Waiting: since it came to where it waits.
       when i.place in ('triage', 'worklog') and i.category <> 'done' then
         (e.field in ('status', 'place') and e.to_value = public.issue_place_label(i.place))
         or (e.field = 'cycle' and e.to_id is null)
       when e.field = 'status' then true
       when i.category = 'done' then false
       -- Planned: it got its status then. (From the Board to a cycle it kept it.)
       when e.field = 'place' then e.from_value in ('Triage', 'Worklog')
       when e.field = 'cycle' then e.from_id is null and i.place = 'cycle' and not exists (
         select 1 from public.issue_events b
          where b.issue_id = i.id and b.field = 'place' and b.created_at = e.created_at and b.from_value = 'Board')
       else false end
     group by i.id
  )
  update public.issues i
     set active_since = case
           when m.place in ('triage', 'worklog') then null
           else coalesce(f.at, case
             when m.place = 'board' or exists (select 1 from public.cycles c where c.id = m.cycle_id and c.state <> 'upcoming')
             then coalesce(b.at, m.created_at) end) end,
         status_since = coalesce(s.at, m.created_at)
    from mine m left join firsts f on f.issue_id = m.id left join backs b on b.issue_id = m.id
         left join since s on s.id = m.id
   where i.id = m.id;
  perform set_config('app.importing', v_importing, true);
end;
$$;

create function public.issues_after_write()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
  v_from   text;
  w        uuid;
  v_event  uuid;
  -- Who this save notifies, gathered and written at the end in one go.
  v_to     uuid[] := '{}';
  v_kinds  public.notification_kind[] := '{}';
  -- The assignees this save added.
  v_added  uuid[];
  v_field  record;
begin
  -- Rows touched while their project is being deleted: nothing to record.
  if not exists (select 1 from public.projects where id = new.project_id) then
    return null;
  end if;
  -- An import brings its own history and watchers, and tells nobody.
  if public.importing() then
    return null;
  end if;

  if new.reporter_id is not null then
    insert into public.issue_watchers values (new.id, new.reporter_id) on conflict do nothing;
  end if;
  if new.assignee_id is not null then
    insert into public.issue_watchers values (new.id, new.assignee_id) on conflict do nothing;
  end if;
  select coalesce(array_agg(x), '{}') into v_added from unnest(new.coassignee_ids) x
   where tg_op = 'INSERT' or not x = any (old.coassignee_ids);
  insert into public.issue_watchers select new.id, x from unnest(v_added) x on conflict do nothing;
  -- Told they're assigned, but not an owner who stays on as an assignee.
  foreach w in array v_added loop
    if tg_op = 'INSERT' or w is distinct from old.assignee_id then
      v_to := v_to || w; v_kinds := v_kinds || 'assigned'::public.notification_kind;
    end if;
  end loop;

  if tg_op = 'INSERT' then
    perform public.log_issue_event(new.id, new.project_id, 'created', null, new.key);
    if new.assignee_id is not null then
      v_to := v_to || new.assignee_id; v_kinds := v_kinds || 'assigned'::public.notification_kind;
    end if;
    foreach w in array public.mentioned_ids(new.description) loop
      v_to := v_to || w; v_kinds := v_kinds || 'mentioned'::public.notification_kind;
    end loop;
    perform public.notify_people(v_to, v_kinds, new.id);
    perform public.chat_notify(new.project_id, 'issue_created', jsonb_build_object('issue_id', new.id));
    return null;
  end if;

  -- In Triage or the Worklog, open work's status is where it waits: said so
  -- here, and nothing to say when only the status kept behind it changed.
  if new.status_id <> old.status_id then
    v_from := public.issue_status_label(old.place, old.status_id);
    v_status := public.issue_status_label(new.place, new.status_id);
  end if;
  if v_status <> v_from then
    insert into public.issue_events (issue_id, project_id, actor_id, field, from_value, to_value, from_id, to_id)
    values (new.id, new.project_id, public.current_profile_id(), 'status',
            v_from, v_status, old.status_id, new.status_id)
    returning id into v_event;
    for w in select profile_id from public.issue_watchers where issue_id = new.id loop
      v_to := v_to || w; v_kinds := v_kinds || 'status_changed'::public.notification_kind;
    end loop;
    perform public.chat_notify(new.project_id, 'status_changed', jsonb_build_object('issue_event_id', v_event));
  end if;
  if new.assignee_id is distinct from old.assignee_id then
    perform public.log_issue_event(new.id, new.project_id, 'assignee',
      (select full_name from public.profiles where id = old.assignee_id),
      (select full_name from public.profiles where id = new.assignee_id), old.assignee_id, new.assignee_id);
    if new.assignee_id is not null then
      v_to := v_to || new.assignee_id; v_kinds := v_kinds || 'assigned'::public.notification_kind;
    end if;
  end if;
  if new.coassignee_ids <> old.coassignee_ids then
    perform public.log_issue_event(new.id, new.project_id, 'coassignees',
      (select string_agg(p.full_name, ', ' order by u.n) from unnest(old.coassignee_ids) with ordinality u(x, n)
         join public.profiles p on p.id = u.x),
      (select string_agg(p.full_name, ', ' order by u.n) from unnest(new.coassignee_ids) with ordinality u(x, n)
         join public.profiles p on p.id = u.x));
  end if;
  -- One line in Chat: the new owner, if there is one, and the assignees added.
  if (new.assignee_id is not null and new.assignee_id is distinct from old.assignee_id) or cardinality(v_added) > 0 then
    perform public.chat_notify(new.project_id, 'issue_assigned', jsonb_build_object('issue_id', new.id,
      'owner', new.assignee_id is not null and new.assignee_id is distinct from old.assignee_id, 'added', to_jsonb(v_added)));
  end if;
  if new.place <> old.place then
    perform public.log_issue_event(new.id, new.project_id, 'place',
      public.issue_place_label(old.place), public.issue_place_label(new.place));
  end if;
  if new.cycle_id is distinct from old.cycle_id then
    perform public.log_issue_event(new.id, new.project_id, 'cycle',
      (select name from public.cycles where id = old.cycle_id),
      (select name from public.cycles where id = new.cycle_id), old.cycle_id, new.cycle_id);
  end if;
  if (new.place, new.cycle_id) is distinct from (old.place, old.cycle_id) then
    -- Sub-tasks follow their parent (issues_guard reads the parent's place).
    update public.issues c set place = new.place, cycle_id = new.cycle_id
      from public.issue_types t
     where c.parent_id = new.id and t.id = c.type_id and t.level = 'subtask'
       and (c.place, c.cycle_id) is distinct from (new.place, new.cycle_id);
  end if;
  if new.priority <> old.priority then
    perform public.log_issue_event(new.id, new.project_id, 'priority', old.priority::text, new.priority::text);
  end if;
  if new.type_id <> old.type_id then
    perform public.log_issue_event(new.id, new.project_id, 'type',
      (select name from public.issue_types where id = old.type_id),
      (select name from public.issue_types where id = new.type_id), old.type_id, new.type_id);
  end if;
  if new.release_id is distinct from old.release_id then
    perform public.log_issue_event(new.id, new.project_id, 'release',
      (select name from public.releases where id = old.release_id),
      (select name from public.releases where id = new.release_id), old.release_id, new.release_id);
  end if;
  if new.parent_id is distinct from old.parent_id then
    perform public.log_issue_event(new.id, new.project_id, 'parent',
      (select key from public.issues where id = old.parent_id),
      (select key from public.issues where id = new.parent_id), old.parent_id, new.parent_id);
  end if;
  if new.story_points is distinct from old.story_points then
    perform public.log_issue_event(new.id, new.project_id, 'story_points',
      old.story_points::text, new.story_points::text);
  end if;
  if new.title <> old.title then
    perform public.log_issue_event(new.id, new.project_id, 'title', old.title, new.title);
  end if;
  if new.due_date is distinct from old.due_date then
    perform public.log_issue_event(new.id, new.project_id, 'due_date', old.due_date::text, new.due_date::text);
  end if;
  if new.labels <> old.labels then
    perform public.log_issue_event(new.id, new.project_id, 'labels',
      array_to_string(old.labels, ', '), array_to_string(new.labels, ', '));
  end if;
  if new.custom <> old.custom then
    -- One entry per custom field, by its name at the time (historyLabel in
    -- src/lib/issues.ts). A deleted field's value going isn't a change.
    for v_field in
      select id, name, kind from public.fields
       where project_id = new.project_id and new.custom -> id::text is distinct from old.custom -> id::text
       order by position
    loop
      perform public.log_issue_event(new.id, new.project_id, 'custom:' || v_field.name,
        public.custom_value_label(v_field.kind, old.custom -> v_field.id::text),
        public.custom_value_label(v_field.kind, new.custom -> v_field.id::text));
    end loop;
  end if;
  if new.flag_reason is distinct from old.flag_reason then
    perform public.log_issue_event(new.id, new.project_id, 'flag', old.flag_reason, new.flag_reason);
    -- Said in the conversation too, as whoever did it (comments_guard
    -- stamps the author; the comment's own trigger tells the watchers).
    -- The reason is plain text: escaped, its lines kept.
    insert into public.comments (issue_id, body)
    values (new.id,
      case
        when new.flag_reason is null then '<p>🚩 <strong>Flag removed</strong></p>'
        else '<p>🚩 <strong>' || case when old.flag_reason is null then 'Flag added' else 'Flag reason changed' end
             || '</strong></p><p>'
             || replace(replace(replace(replace(replace(new.flag_reason,
                  '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;'), E'\n', '<br>')
             || '</p>'
      end);
  end if;
  if new.description <> old.description then
    perform public.log_issue_event(new.id, new.project_id, 'description', null, null);
    foreach w in array public.mentioned_ids(new.description) loop
      if not (w = any (public.mentioned_ids(old.description))) then
        v_to := v_to || w; v_kinds := v_kinds || 'mentioned'::public.notification_kind;
      end if;
    end loop;
  end if;
  perform public.notify_people(v_to, v_kinds, new.id, null, v_status);
  return null;
end;
$$;

create trigger issues_after_write
  after insert or update on public.issues
  for each row execute function public.issues_after_write();

-- A comment is its author's to edit, and theirs or a manager's to delete, for
-- 15 minutes; after that only a project's admins change it (COMMENT_EDIT_MS
-- in src/lib/permissions.ts mirrors the limit). Whether it's locked for you.
create function public.comment_locked(p_created_at timestamptz, p_issue uuid)
returns boolean language sql stable set search_path = '' as $$
  select auth.uid() is not null and p_created_at <= now() - interval '15 minutes'
     and not public.can_admin_project((select project_id from public.issues where id = p_issue));
$$;

create function public.comments_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_parent public.comments;
begin
  if tg_op = 'DELETE' then
    -- Its issue going (already gone here) takes its comments, however old.
    if public.comment_locked(old.created_at, old.issue_id) and exists (select 1 from public.issues where id = old.issue_id) then
      raise exception 'Only an admin can delete a comment after 15 minutes.' using errcode = '42501';
    end if;
    return old;
  end if;
  -- Replies are one level deep: to a comment on the same issue, never to a reply.
  if tg_op = 'INSERT' and new.parent_id is not null then
    select * into v_parent from public.comments where id = new.parent_id and issue_id = new.issue_id;
    if not found then
      raise exception 'The comment you are replying to is no longer there.' using errcode = '23514';
    elsif v_parent.parent_id is not null then
      raise exception 'A reply can''t be replied to: reply to the comment it is under.' using errcode = '23514';
    end if;
  end if;
  if tg_op = 'INSERT' and public.importing() then
    -- An import keeps the comment's own author and dates.
    return new;
  elsif tg_op = 'INSERT' then
    new.author_id := public.current_profile_id();
    new.created_at := now();
    new.edited_at := null;
  else
    if new.parent_id is distinct from old.parent_id then
      if new.parent_id is null and not exists (select 1 from public.comments where id = old.parent_id) then
        -- Its comment was deleted: a comment of its own now, not an edit.
        return new;
      end if;
      raise exception 'A reply stays under its comment.' using errcode = '42501';
    end if;
    if new.issue_id <> old.issue_id or new.author_id is distinct from old.author_id then
      raise exception 'A comment stays on its issue and with its author.' using errcode = '42501';
    end if;
    if public.comment_locked(old.created_at, old.issue_id) then
      raise exception 'Only an admin can edit a comment after 15 minutes.' using errcode = '42501';
    end if;
    new.edited_at := now();
  end if;
  return new;
end;
$$;

create trigger comments_guard
  before insert or update or delete on public.comments
  for each row execute function public.comments_guard();

create function public.comments_after_write()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_mentioned uuid[] := public.mentioned_ids(new.body);
  v_new       uuid[];
  v_watchers  uuid[];
begin
  -- An import brings its own watchers, and tells nobody.
  if public.importing() then
    return null;
  end if;
  if tg_op = 'UPDATE' then
    -- Only the people newly mentioned by the edit.
    select coalesce(array_agg(m), '{}') into v_new
      from unnest(v_mentioned) m where not (m = any (public.mentioned_ids(old.body)));
    perform public.notify_people(v_new, array_fill('mentioned'::public.notification_kind, array[cardinality(v_new)]),
                                 new.issue_id, new.id);
    return null;
  end if;

  if new.author_id is not null then
    insert into public.issue_watchers values (new.issue_id, new.author_id) on conflict do nothing;
  end if;
  -- A watcher who is also mentioned is told once, as mentioned.
  select coalesce(array_agg(profile_id), '{}') into v_watchers
    from public.issue_watchers where issue_id = new.issue_id and not (profile_id = any (v_mentioned));
  perform public.notify_people(
    v_mentioned || v_watchers,
    array_fill('mentioned'::public.notification_kind, array[cardinality(v_mentioned)])
      || array_fill('commented'::public.notification_kind, array[cardinality(v_watchers)]),
    new.issue_id, new.id);
  perform public.chat_notify((select project_id from public.issues where id = new.issue_id),
                             'comment_added', jsonb_build_object('comment_id', new.id));
  return null;
end;
$$;
create trigger comments_after_write
  after insert or update on public.comments
  for each row execute function public.comments_after_write();

-- Reactions tell nobody: no notification, no Chat.
create function public.comment_reactions_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.profile_id := public.current_profile_id();
    select issue_id into new.issue_id from public.comments where id = new.comment_id;
  elsif new.comment_id <> old.comment_id or new.issue_id <> old.issue_id or new.profile_id <> old.profile_id then
    raise exception 'A reaction stays on its comment and with its person.' using errcode = '42501';
  end if;
  new.created_at := now();
  return new;
end;
$$;
create trigger comment_reactions_guard
  before insert or update on public.comment_reactions
  for each row execute function public.comment_reactions_guard();

create function public.issue_links_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- An import keeps who made the link.
  if public.importing() then
    return new;
  end if;
  new.created_by := public.current_profile_id();
  return new;
end;
$$;

create trigger issue_links_stamp
  before insert on public.issue_links
  for each row execute function public.issue_links_stamp();

create function public.documents_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null then
    new.created_by := public.current_profile_id();
  end if;
  if new.issue_id is not null
     and not exists (select 1 from public.issues where id = new.issue_id and project_id = new.project_id) then
    raise exception 'That issue is not in this project.' using errcode = '23514';
  end if;
  new.title := trim(new.title);
  return new;
end;
$$;

create trigger documents_stamp
  before insert on public.documents
  for each row execute function public.documents_stamp();

create function public.issue_web_links_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and auth.uid() is not null then
    new.created_by := public.current_profile_id();
  end if;
  new.title := nullif(trim(new.title), '');
  return new;
end;
$$;

create trigger issue_web_links_stamp
  before insert or update on public.issue_web_links
  for each row execute function public.issue_web_links_stamp();

-- The issue a stored attachment belongs to: its path's first folder (null if
-- that isn't an id).
create function public.attachment_object_issue(p_name text)
returns uuid language plpgsql immutable set search_path = '' as $$
begin
  return split_part(p_name, '/', 1)::uuid;
exception when invalid_text_representation then
  return null;
end;
$$;

-- An object may be removed once no attachment names it (its row was deleted
-- first, by its uploader or a manager), by whoever edits its issue, or by
-- anyone once the issue itself is gone.
create function public.attachment_object_removable(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.attachments where storage_path = p_name)
     and (public.can_edit_issue(public.attachment_object_issue(p_name))
          or not exists (select 1 from public.issues where id = public.attachment_object_issue(p_name)));
$$;

create function public.attachments_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_meta jsonb;
begin
  if auth.uid() is not null then
    new.uploaded_by := public.current_profile_id();
    new.web_view_link := null;
    if new.storage_path is null or public.attachment_object_issue(new.storage_path) is distinct from new.issue_id then
      raise exception 'A file must be stored under its issue.' using errcode = '23514';
    end if;
    if new.comment_id is not null and not exists (
      select 1 from public.comments where id = new.comment_id and author_id = new.uploaded_by
    ) then
      raise exception 'You can only add files to your own comments.' using errcode = '42501';
    end if;
    -- Adding a file is an edit.
    if exists (select 1 from public.comments where id = new.comment_id and public.comment_locked(created_at, issue_id)) then
      raise exception 'Only an admin can add files to a comment after 15 minutes.' using errcode = '42501';
    end if;
  end if;
  if new.storage_path is not null then
    select metadata into v_meta from storage.objects where bucket_id = 'attachments' and name = new.storage_path;
    if not found then
      raise exception 'That file was not uploaded.' using errcode = '23514';
    end if;
    new.size_bytes := coalesce((v_meta ->> 'size')::bigint, new.size_bytes);
    new.mime_type := coalesce(nullif(v_meta ->> 'mimetype', ''), new.mime_type);
  end if;
  new.file_name := left(trim(new.file_name), 255);
  return new;
end;
$$;

create trigger attachments_guard
  before insert on public.attachments
  for each row execute function public.attachments_guard();

-- The projects a filter names that its owner can see.
create function public.filter_projects(p_query jsonb, p_owner uuid)
returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(p.id order by p.id), '{}') from public.projects p
   where jsonb_typeof(p_query -> 'projects') = 'array' and (p_query -> 'projects') ? p.id::text
     and public.role_in_project(p_owner, p.id) is not null;
$$;

-- Stamps the owner, and settles who sees it: a 'projects' filter's projects
-- come from the filter itself; a 'people' one keeps active people, never the
-- owner, and with nobody left is private.
create function public.saved_filters_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.owner_id := public.current_profile_id();
  elsif new.owner_id <> old.owner_id then
    raise exception 'A filter keeps its owner.' using errcode = '42501';
  end if;
  new.project_ids := public.filter_projects(new.query, new.owner_id);
  -- The previous build's "share with everyone".
  if tg_op = 'INSERT' and new.shared and new.visibility = 'private' then
    new.visibility := case when new.project_ids = '{}' then 'people' else 'projects' end;
    new.shared_with := array(select id from public.profiles where active);
  end if;
  if new.visibility = 'projects' and new.project_ids = '{}' then
    raise exception 'Filter by a project first, to share the filter with its people.' using errcode = '23514';
  end if;
  if new.visibility <> 'projects' then
    new.project_ids := '{}';
  end if;
  new.shared_with := case when new.visibility = 'people' then array(
    select distinct a from unnest(new.shared_with) a
     where a <> new.owner_id and exists (select 1 from public.profiles p where p.id = a and p.active)
     order by a) else '{}' end;
  if new.visibility = 'people' and new.shared_with = '{}' then
    new.visibility := 'private';
  end if;
  new.shared := new.visibility <> 'private';
  return new;
end;
$$;

create trigger saved_filters_stamp
  before insert or update on public.saved_filters
  for each row execute function public.saved_filters_stamp();

create function public.saved_filter_pins_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.profile_id := public.current_profile_id();
  elsif new.profile_id <> old.profile_id or new.filter_id <> old.filter_id then
    raise exception 'A pin keeps its owner and filter.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger saved_filter_pins_stamp
  before insert or update on public.saved_filter_pins
  for each row execute function public.saved_filter_pins_stamp();

create function public.project_filters_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and auth.uid() is not null then
    new.created_by := public.current_profile_id();
  end if;
  new.name := trim(new.name);
  return new;
end;
$$;

create trigger project_filters_stamp
  before insert or update on public.project_filters
  for each row execute function public.project_filters_stamp();

create function public.issues_remember_labels()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.project_labels (project_id, name)
  select new.project_id, l from unnest(new.labels) l
  on conflict do nothing;
  return null;
end;
$$;
create trigger issues_remember_labels
  after insert or update of labels on public.issues
  for each row when (new.labels <> '{}') execute function public.issues_remember_labels();

create function public.project_labels_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- The project going takes its labels, used or not.
  if exists (select 1 from public.projects where id = old.project_id)
     and exists (select 1 from public.issues where project_id = old.project_id and labels @> array[old.name]) then
    raise exception 'The label % is on an issue: only unused labels can be deleted.', old.name using errcode = '23514';
  end if;
  return old;
end;
$$;
create trigger project_labels_guard
  before delete on public.project_labels
  for each row execute function public.project_labels_guard();

-- A project's labels that no issue has any more: what its admins may delete.
create function public.unused_labels(p_project uuid)
returns setof text language sql stable security definer set search_path = '' as $$
  select l.name from public.project_labels l
   where l.project_id = p_project and public.can_admin_project(p_project)
     and not exists (select 1 from public.issues i where i.project_id = p_project and i.labels @> array[l.name])
   order by l.name;
$$;

-- Recent activity on the Work page: for each issue you watch, its latest
-- change or comment, newest first. Security invoker, so the issue, history
-- and comment policies decide what you see.
create function public.watched_activity(p_limit integer default 50)
returns table (issue_id uuid, at timestamptz, actor_id uuid, kind text, field text, to_value text)
language sql stable security invoker set search_path = '' as $$
  with mine as (
    select w.issue_id from public.issue_watchers w
     where w.profile_id = (select public.current_profile_id())
  ),
  activity as (
    select e.issue_id, e.created_at as at, e.actor_id, 'change'::text as kind, e.field, e.to_value
      from public.issue_events e join mine m on m.issue_id = e.issue_id
    union all
    select c.issue_id, c.created_at, c.author_id, 'comment'::text, null::text, null::text
      from public.comments c join mine m on m.issue_id = c.issue_id
  ),
  latest as (
    select distinct on (a.issue_id) a.* from activity a
     where exists (select 1 from public.issues i where i.id = a.issue_id)
     order by a.issue_id, a.at desc
  )
  select l.issue_id, l.at, l.actor_id, l.kind, l.field, l.to_value from latest l
   order by l.at desc
   limit least(greatest(coalesce(p_limit, 50), 1), 200);
$$;

-- Whether someone is on a todo list: its owner, or a person they share it with.
create function public.on_todo_list(p_list uuid, p_profile uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.todo_lists l
                  where l.id = p_list and (l.owner_id = p_profile or l.shared_with @> array[p_profile]));
$$;

-- Stamps the owner, keeps them on the todo's list (taken off it, or moved to
-- a list they're not on, it becomes the mover's), and assigns only people on
-- the list. Ties a todo only to an issue or project you can see (an issue's
-- todo takes the issue's project).
create function public.todos_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := public.current_profile_id();
  v_moved boolean := tg_op = 'INSERT' or new.list_id is distinct from old.list_id;
begin
  if tg_op = 'INSERT' then
    new.owner_id := v_me;
  elsif v_moved then
    new.owner_id := old.owner_id;
    -- Taken off a list, it goes to the mover's Inbox; when its list was
    -- just deleted, to that of whoever added it.
    if (new.list_id is null and exists (select 1 from public.todo_lists where id = old.list_id))
       or (new.list_id is not null and not public.on_todo_list(new.list_id, new.owner_id)) then
      new.owner_id := coalesce(v_me, new.owner_id);
    end if;
  elsif new.owner_id <> old.owner_id and (old.list_id is null or public.on_todo_list(old.list_id, old.owner_id)) then
    raise exception 'A todo keeps its owner.' using errcode = '42501';
  end if;
  if v_moved and new.list_id is not null and v_me is not null and not public.on_todo_list(new.list_id, v_me) then
    raise exception 'You''re not on that list.' using errcode = '42501';
  end if;

  if new.list_id is null then
    new.assignee_id := null;
  elsif new.assignee_id is not null and (v_moved or new.assignee_id is distinct from old.assignee_id)
     and not public.on_todo_list(new.list_id, new.assignee_id) then
    -- Moved to a list they're not on, it's nobody's; assigning them is refused.
    if tg_op = 'UPDATE' and new.assignee_id is not distinct from old.assignee_id then
      new.assignee_id := null;
    else
      raise exception 'Only people on the list can be assigned its todos.' using errcode = '23514';
    end if;
  end if;

  if new.issue_id is not null and (tg_op = 'INSERT' or new.issue_id is distinct from old.issue_id)
     and auth.uid() is not null and not public.can_view_issue(new.issue_id) then
    raise exception 'You can''t tie a todo to that issue.' using errcode = '42501';
  end if;
  if new.issue_id is not null then
    new.project_id := (select project_id from public.issues where id = new.issue_id);
  elsif new.project_id is not null and (tg_op = 'INSERT' or new.project_id is distinct from old.project_id)
     and auth.uid() is not null and not public.can_view_project(new.project_id) then
    raise exception 'You can''t tie a todo to that project.' using errcode = '42501';
  end if;
  -- The previous build's people on a todo.
  if new.shared_with <> '{}' then
    raise exception 'Todos are now shared through lists. Reload to update the app, then share a list.' using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger todos_guard
  before insert or update on public.todos
  for each row execute function public.todos_guard();

-- Tells someone a todo was assigned to them.
create function public.todos_tell_assignee()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.assignee_id is not null and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id) then
    perform public.notify_todo_people(array[new.assignee_id], 'todo_assigned', new.list_id, new.id, new.title);
  end if;
  return null;
end;
$$;

create trigger todos_tell_assignee
  after insert or update on public.todos
  for each row execute function public.todos_tell_assignee();

-- The previous build reads where a todo sits from todo_places.
create function public.todos_copy_place()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.todo_places where todo_id = new.id;
  insert into public.todo_places (todo_id, profile_id, list_id)
    select new.id, l.owner_id, l.id from public.todo_lists l where l.id = new.list_id;
  return null;
end;
$$;

create trigger todos_copy_place
  after insert or update of list_id on public.todos
  for each row execute function public.todos_copy_place();

-- For the previous build. To be dropped.
create function public.todo_leave(p_todo uuid)
returns void language plpgsql set search_path = '' as $$
begin
  raise exception 'Todos are now shared through lists. Reload to update the app, then leave the list.' using errcode = '22023';
end;
$$;

-- Stamps the owner, and keeps a list's people to active ones, each once,
-- never the owner.
create function public.todo_lists_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.owner_id := public.current_profile_id();
  elsif new.owner_id <> old.owner_id then
    raise exception 'A list keeps its owner.' using errcode = '42501';
  end if;
  new.name := trim(new.name);
  new.shared_with := array(
    select p.id from public.profiles p
     where p.id = any (new.shared_with) and p.id <> new.owner_id and p.active order by p.id);
  return new;
end;
$$;

create trigger todo_lists_stamp
  before insert or update on public.todo_lists
  for each row execute function public.todo_lists_stamp();

-- Someone off a list is unassigned from its todos; the ones they added stay,
-- as the list owner's. Someone new on it is told.
create function public.todo_lists_people_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_was uuid[] := case when tg_op = 'UPDATE' then old.shared_with else '{}' end;
  v_off uuid[] := array(select unnest(v_was) except select unnest(new.shared_with));
  v_on  uuid[] := array(select unnest(new.shared_with) except select unnest(v_was));
begin
  if v_off <> '{}' then
    update public.todos
       set assignee_id = case when assignee_id = any (v_off) then null else assignee_id end,
           owner_id = case when owner_id = any (v_off) then new.owner_id else owner_id end
     where list_id = new.id and (assignee_id = any (v_off) or owner_id = any (v_off));
  end if;
  if v_on <> '{}' then
    perform public.notify_todo_people(v_on, 'list_shared', new.id, null, new.name);
  end if;
  return null;
end;
$$;

create trigger todo_lists_people_changed
  after insert or update on public.todo_lists
  for each row execute function public.todo_lists_people_changed();

-- Anyone on a list adds people to it (the list itself is its owner's to write).
create function public.todo_list_add_people(p_list uuid, p_people uuid[])
returns public.todo_lists language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := public.current_profile_id();
  v_list public.todo_lists;
begin
  if v_me is null or not public.on_todo_list(p_list, v_me) then
    raise exception 'You''re not on that list.' using errcode = '42501';
  end if;
  update public.todo_lists set shared_with = shared_with || p_people where id = p_list returning * into v_list;
  return v_list;
end;
$$;

-- Taking yourself off a list someone shared with you (after which you can't
-- see it, so a plain update can't do it).
create function public.todo_list_leave(p_list uuid)
returns void language sql security definer set search_path = '' as $$
  update public.todo_lists set shared_with = array_remove(shared_with, public.current_profile_id())
   where id = p_list and shared_with @> array[public.current_profile_id()];
$$;

-- For the previous build: the app sets list_id. To be dropped.
create function public.todo_move(p_todo uuid, p_list uuid)
returns void language plpgsql set search_path = '' as $$
begin
  update public.todos set list_id = p_list where id = p_todo;
  if not found then
    raise exception 'You can''t move that todo.' using errcode = '42501';
  end if;
end;
$$;

create function public.note_labels_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.owner_id := public.current_profile_id();
  elsif new.owner_id <> old.owner_id then
    raise exception 'A label keeps its owner.' using errcode = '42501';
  end if;
  new.name := trim(new.name);
  return new;
end;
$$;

create trigger note_labels_stamp
  before insert or update on public.note_labels
  for each row execute function public.note_labels_stamp();

-- A removed label comes off its owner's notes; the notes stay.
create function public.note_labels_after_delete()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.notes set label_ids = array_remove(label_ids, old.id)
   where owner_id = old.owner_id and old.id = any (label_ids);
  return old;
end;
$$;

create trigger note_labels_after_delete
  after delete on public.note_labels
  for each row execute function public.note_labels_after_delete();

-- Stamps the owner, keeps only their own labels and projects they can see,
-- moves updated_at only when the title or text changes, and stamps
-- archived_at (unpinning the note).
create function public.notes_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.owner_id := public.current_profile_id();
    new.archived_at := null;
  elsif new.owner_id <> old.owner_id then
    raise exception 'A note keeps its owner.' using errcode = '42501';
  elsif new.title is distinct from old.title or new.body is distinct from old.body then
    new.updated_at := now();
  end if;
  -- Archived now, whatever time the client sent; an archived note stays as
  -- it was archived, and is off the dashboard.
  if new.archived_at is not null then
    new.archived_at := case when tg_op = 'UPDATE' and old.archived_at is not null then old.archived_at else now() end;
    new.pinned := false;
  end if;
  if new.project_id is not null and (tg_op = 'INSERT' or new.project_id is distinct from old.project_id)
     and auth.uid() is not null and not public.can_view_project(new.project_id) then
    raise exception 'You can''t link a note to that project.' using errcode = '42501';
  end if;
  select coalesce(array_agg(distinct l), '{}') into new.label_ids
    from unnest(new.label_ids) l
   where exists (select 1 from public.note_labels nl where nl.id = l and nl.owner_id = new.owner_id);
  if new.meeting_id is null then
    new.meeting_title := null;
    new.meeting_on := null;
  end if;
  new.meeting_title := nullif(trim(new.meeting_title), '');
  new.title := trim(new.title);
  return new;
end;
$$;

create trigger notes_guard
  before insert or update on public.notes
  for each row execute function public.notes_guard();

-- Deactivating someone drops their Google Calendar connection.
create function public.profiles_drop_calendar()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.calendar_connections where profile_id = new.id;
  return new;
end;
$$;

create trigger profiles_drop_calendar
  after update of active on public.profiles
  for each row when (old.active and not new.active)
  execute function public.profiles_drop_calendar();

-- Deactivating someone drops their devices.
create function public.profiles_drop_push()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.push_subscriptions where profile_id = new.id;
  return new;
end;
$$;

create trigger profiles_drop_push
  after update of active on public.profiles
  for each row when (old.active and not new.active)
  execute function public.profiles_drop_push();

-- Sprints: start and complete are the only state changes.
-- Brings a project's cycles up to date: a cycle whose last day has passed
-- ends (what it finished stays in it, the rest rolls into the next), the
-- upcoming one becomes current, and there is always a new upcoming one.
-- The first cycle starts on this week's Monday. Anyone who can see the
-- project may call it; it only does what time already decided. Archived
-- projects and projects with cycles off are left as they are.
create function public.cycles_sync(p_project uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_project public.projects;
  v_cur     public.cycles;
  v_next    public.cycles;
  -- The company's day (lib/constants COMPANY_TIME_ZONE): cycles turn over at its midnight.
  v_today   date := (now() at time zone 'Asia/Karachi')::date;
  v_number  integer;
begin
  if not public.can_view_project(p_project) then
    raise exception 'You can''t see this project.' using errcode = '42501';
  end if;
  select * into v_project from public.projects where id = p_project for update;
  if v_project.archived_at is not null or 'cycles' = any (v_project.disabled_features) then
    return;
  end if;
  -- Lets issues_guard know the rollover below is time's doing, not the caller's.
  perform set_config('app.cycle_sync', 'on', true);
  loop
    select * into v_cur from public.cycles where project_id = p_project and state = 'current';
    if not found then
      select * into v_next from public.cycles where project_id = p_project and state = 'upcoming';
      if found and v_next.start_date > v_today then
        exit;
      elsif found then
        update public.cycles set state = 'current', started_at = now() where id = v_next.id returning * into v_cur;
      else
        select coalesce(max(number), 0) + 1 into v_number from public.cycles where project_id = p_project;
        insert into public.cycles (project_id, number, name, state, start_date, end_date, started_at)
        values (p_project, v_number, 'Cycle ' || v_number, 'current',
                v_today - (extract(isodow from v_today)::integer - 1),
                v_today - (extract(isodow from v_today)::integer - 1) + v_project.cycle_weeks * 7 - 1, now())
        returning * into v_cur;
      end if;
      -- What it starts with: what was planned into it, and what rolled over.
      insert into public.cycle_issues (cycle_id, issue_id, committed, points_at_start)
      select v_cur.id, i.id, true, i.story_points from public.issues i where i.cycle_id = v_cur.id
      on conflict (cycle_id, issue_id) do nothing;
      -- What was planned into it starts ageing now (issues_guard).
      update public.issues set active_since = now() where cycle_id = v_cur.id and active_since is null;
      perform public.chat_notify(p_project, 'cycle_started', jsonb_build_object('cycle_id', v_cur.id));
    end if;
    exit when v_cur.end_date >= v_today;

    -- It's over.
    select * into v_next from public.cycles where project_id = p_project and state = 'upcoming';
    if not found then
      insert into public.cycles (project_id, number, name, state, start_date, end_date)
      values (p_project, v_cur.number + 1, 'Cycle ' || (v_cur.number + 1), 'upcoming',
              v_cur.end_date + 1, v_cur.end_date + v_project.cycle_weeks * 7)
      returning * into v_next;
    end if;
    insert into public.cycle_issues (cycle_id, issue_id, points_at_end, completed)
    select v_cur.id, i.id, i.story_points, s.category = 'done'
      from public.issues i join public.project_statuses s on s.id = i.status_id
     where i.cycle_id = v_cur.id
    on conflict (cycle_id, issue_id) do update
      set points_at_end = excluded.points_at_end, completed = excluded.completed;
    update public.issues i set cycle_id = v_next.id
      from public.project_statuses s
     where i.cycle_id = v_cur.id and s.id = i.status_id and s.category <> 'done';
    update public.cycles set state = 'past', completed_at = now() where id = v_cur.id;
    perform public.chat_notify(p_project, 'cycle_completed', jsonb_build_object('cycle_id', v_cur.id));
  end loop;

  if v_cur.id is not null and not exists (select 1 from public.cycles where project_id = p_project and state = 'upcoming') then
    insert into public.cycles (project_id, number, name, state, start_date, end_date)
    values (p_project, v_cur.number + 1, 'Cycle ' || (v_cur.number + 1), 'upcoming',
            v_cur.end_date + 1, v_cur.end_date + v_project.cycle_weeks * 7);
  end if;
  perform set_config('app.cycle_sync', '', true);
end;
$$;

-- Every project the caller can see whose cycles are due a change: what the
-- app runs as it loads, so the current cycles it reads are today's.
create function public.cycles_sync_all()
returns void language plpgsql security definer set search_path = '' as $$
declare
  p uuid;
begin
  for p in
    select pr.id from public.projects pr
     where pr.archived_at is null and not ('cycles' = any (pr.disabled_features))
       and public.can_view_project(pr.id)
       and not exists (select 1 from public.cycles c
                        where c.project_id = pr.id and c.state = 'current'
                          and c.end_date >= (now() at time zone 'Asia/Karachi')::date)
  loop
    perform public.cycles_sync(p);
  end loop;
end;
$$;

create function public.releases_after_write()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.google_event_id is not null then
      perform public.call_function('calendar-sync', jsonb_build_object(
        'kind', 'release', 'id', old.id, 'google_event_id', old.google_event_id, 'deleted', true));
    end if;
    return null;
  end if;
  if tg_op = 'UPDATE' and new.status = 'released' and old.status <> 'released' then
    perform public.chat_notify(new.project_id, 'release_released', jsonb_build_object('release_id', new.id));
    perform public.workspace_chat_notify('release_released', jsonb_build_object('release_id', new.id));
  end if;
  if tg_op = 'INSERT' and new.release_date is not null
     or tg_op = 'UPDATE' and (new.name, new.release_date, new.status, new.description)
                             is distinct from (old.name, old.release_date, old.status, old.description) then
    perform public.call_function('calendar-sync', jsonb_build_object('kind', 'release', 'id', new.id));
  end if;
  return null;
end;
$$;

create trigger releases_after_write
  after insert or update or delete on public.releases
  for each row execute function public.releases_after_write();

-- ---------------------------------------------------------------------------
-- Seed: the standard issue types
-- ---------------------------------------------------------------------------
insert into public.issue_types (name, level, icon, color) values
  ('Epic', 'epic', 'epic', '#904ee2'),
  ('Story', 'standard', 'story', '#63ba3c'),
  ('Task', 'standard', 'task', '#4bade8'),
  ('Bug', 'standard', 'bug', '#e5493a'),
  ('Sub-task', 'subtask', 'subtask', '#4bade8');

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

-- Everything below needs a bound, active profile; anon gets nothing.
grant select on public.profiles to authenticated;
grant insert (email, full_name, title, app_role, active) on public.profiles to authenticated;
grant update (email, full_name, title, app_role, active, issue_view) on public.profiles to authenticated;

-- Projects are created only by project_create; key, counter and Drive folder
-- are never client-writable.
grant select, delete on public.projects to authenticated;
grant update (name, description, visibility, lead_id, color, archived_at, disabled_features, summary_widgets,
  test_types, test_levels, test_environments, cycle_weeks)
  on public.projects to authenticated;

grant select, delete on public.project_members to authenticated;
grant insert (project_id, profile_id, role) on public.project_members to authenticated;
grant update (role) on public.project_members to authenticated;

grant select, delete on public.project_statuses to authenticated;
-- Written only by project_workflow_save.
grant select on public.status_transitions to authenticated;
grant insert (project_id, name, category, column_id) on public.project_statuses to authenticated;
grant update (name, category, column_id) on public.project_statuses to authenticated;

-- Made by saving an issue, never directly.
grant select, delete on public.project_labels to authenticated;

-- Positions only through board_columns_reorder.
grant select, delete on public.board_columns to authenticated;
grant insert (project_id, name, wip_limit) on public.board_columns to authenticated;
grant update (name, wip_limit) on public.board_columns to authenticated;

grant select, delete on public.issue_types to authenticated;
grant insert (name, level, icon, color, archived) on public.issue_types to authenticated;
grant update (name, level, icon, color, archived) on public.issue_types to authenticated;

grant select, delete on public.fields to authenticated;
grant insert (project_id, name, kind, options, issue_type_ids, required) on public.fields to authenticated;
grant update (name, options, issue_type_ids, required) on public.fields to authenticated;

grant select on public.project_integrations to authenticated;
grant insert (project_id, chat_webhook_url, chat_events) on public.project_integrations to authenticated;
grant update (chat_webhook_url, chat_events) on public.project_integrations to authenticated;

grant select on public.workspace_settings to authenticated;
grant update (chat_webhook_url, chat_events) on public.workspace_settings to authenticated;

-- Made, dated and moved on only by cycles_sync; managers name them.
grant select on public.cycles to authenticated;
grant update (name, goal) on public.cycles to authenticated;

grant select, delete on public.releases to authenticated;
grant insert (project_id, name, description, start_date, release_date, status, notes) on public.releases to authenticated;
grant update (name, description, start_date, release_date, status, notes) on public.releases to authenticated;

-- Decisions only through release_decide.
grant select, delete on public.release_approvers to authenticated;
grant insert (release_id, profile_id) on public.release_approvers to authenticated;

-- number, key, resolved_at, created_by and its ages are set by issues_guard; so is the
-- place when not given, which only admins and managers change.
grant select, delete on public.issues to authenticated;
grant insert (project_id, type_id, status_id, title, description, priority, assignee_id, reporter_id, parent_id,
              place, cycle_id, release_id, story_points, start_date, due_date, labels, rank, custom, coassignee_ids)
  on public.issues to authenticated;
-- A flag is set and removed by whoever may edit the issue; who and when are stamped.
grant update (type_id, status_id, title, description, priority, assignee_id, reporter_id, parent_id,
              place, cycle_id, release_id, story_points, start_date, due_date, labels, rank, custom, flag_reason, coassignee_ids)
  on public.issues to authenticated;

grant select on public.issue_events, public.cycle_issues to authenticated;

grant select, delete on public.issue_links to authenticated;
grant insert (source_id, target_id, kind) on public.issue_links to authenticated;
grant select on public.issue_dev_links to authenticated;

grant select, delete on public.issue_watchers to authenticated;
grant insert (issue_id, profile_id) on public.issue_watchers to authenticated;

grant select, delete on public.comments to authenticated;
grant insert (issue_id, parent_id, body) on public.comments to authenticated;
grant update (body) on public.comments to authenticated;

grant select, delete on public.comment_reactions to authenticated;
grant insert (comment_id, kind) on public.comment_reactions to authenticated;
grant update (kind) on public.comment_reactions to authenticated;

-- The app adds a row after uploading the file; attachments_guard fills the rest.
grant select, delete on public.attachments to authenticated;
grant insert (issue_id, file_name, mime_type, size_bytes, storage_path, comment_id) on public.attachments to authenticated;

grant select, delete on public.documents to authenticated;
grant insert (project_id, issue_id, title, url, doc_type) on public.documents to authenticated;
grant update (title, issue_id) on public.documents to authenticated;

grant select, delete on public.issue_web_links to authenticated;
grant insert (issue_id, url, title, icon) on public.issue_web_links to authenticated;
grant update (url, title, icon) on public.issue_web_links to authenticated;

grant select, delete on public.saved_filters to authenticated;
-- project_ids and shared are saved_filters_stamp's (the previous build still inserts shared).
grant insert (name, query, shared, visibility, shared_with) on public.saved_filters to authenticated;
grant update (name, query, visibility, shared_with) on public.saved_filters to authenticated;

grant select, delete on public.saved_filter_pins to authenticated;
grant insert (filter_id, position) on public.saved_filter_pins to authenticated;
grant update (position) on public.saved_filter_pins to authenticated;

grant select, delete on public.project_filters to authenticated;
grant insert (project_id, name, query, shared) on public.project_filters to authenticated;
grant update (name, query, shared) on public.project_filters to authenticated;

grant select, delete on public.todos to authenticated;
grant insert (title, notes, due_on, done_at, issue_id, project_id, position, shared_with, list_id, assignee_id)
  on public.todos to authenticated;
grant update (title, notes, due_on, done_at, issue_id, project_id, position, shared_with, list_id, assignee_id)
  on public.todos to authenticated;

grant select, delete on public.todo_lists to authenticated;
grant insert (name, color, position, shared_with) on public.todo_lists to authenticated;
grant update (name, color, position, shared_with) on public.todo_lists to authenticated;
-- Written only by todos_copy_place.
grant select on public.todo_places to authenticated;

grant select, delete on public.note_labels to authenticated;
grant insert (name) on public.note_labels to authenticated;
grant update (name) on public.note_labels to authenticated;

grant select, delete on public.notes to authenticated;
grant insert (title, body, color, label_ids, project_id, pinned, meeting_id, meeting_title, meeting_on) on public.notes to authenticated;
grant update (title, body, color, label_ids, project_id, pinned, meeting_id, meeting_title, meeting_on, archived_at) on public.notes to authenticated;

grant select, delete on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

-- Written only by save_push_subscription(); the keys are never read back.
grant select (id, profile_id, endpoint, device, created_at, last_used_at), delete
  on public.push_subscriptions to authenticated;

-- key, number, created_by and the last_* columns are the triggers'.
grant select, delete on public.test_cases to authenticated;
grant insert (project_id, issue_id, title, description, expected, type, level, areas, rank) on public.test_cases to authenticated;
grant update (issue_id, title, description, expected, type, level, areas, rank) on public.test_cases to authenticated;
-- Results are added, never changed; project, author and source are the trigger's.
grant select, delete on public.test_results to authenticated;
grant insert (case_id, status, reason, environment) on public.test_results to authenticated;
-- Runs are written only by the api function; a project's managers may delete one (and its results).
grant select, delete on public.test_runs to authenticated;
-- Written only by the triggers.
grant select on public.test_case_events to authenticated;
-- Made and revoked only through the RPCs; the hash is never read back.
grant select (id, profile_id, project_id, name, prefix, scopes, created_by, created_at, expires_at, last_used_at, revoked_at)
  on public.api_tokens to authenticated;

-- RLS helpers (evaluated as the caller) and the RPCs the app calls.
grant execute on function
  public.current_profile_id(), public.via_api(), public.is_admin(), public.project_role_of(uuid),
  public.can_view_project(uuid), public.can_edit_project(uuid), public.can_admin_project(uuid),
  public.can_manage_project(uuid), public.can_view_issue(uuid), public.can_edit_issue(uuid),
  public.epic_id(public.issues),
  public.attachment_object_issue(text), public.attachment_object_removable(text),
  public.bind_profile(), public.project_create(text, text, public.project_visibility, text, text[]),
  public.project_statuses_reorder(uuid, uuid[]), public.board_columns_reorder(uuid, uuid[]),
  public.project_workflow_save(uuid, boolean, jsonb),
  public.fields_reorder(uuid, uuid[]), public.project_rerank(uuid), public.cycles_sync(uuid),
  public.cycles_sync_all(), public.todo_leave(uuid), public.todo_move(uuid, uuid), public.todo_list_leave(uuid), public.todo_list_add_people(uuid, uuid[]),
  public.save_push_subscription(text, text, text, text, boolean), public.send_test_notification(),
  public.watched_activity(integer), public.unused_labels(uuid), public.release_decide(uuid, public.release_decision, text),
  public.release_request_approval(uuid), public.test_cases_rerank(uuid),
  public.api_token_create(text, uuid, boolean, text[], integer), public.api_token_revoke(uuid)
  to authenticated;

grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.project_statuses enable row level security;
alter table public.board_columns enable row level security;
alter table public.project_labels enable row level security;
alter table public.status_transitions enable row level security;
alter table public.issue_types enable row level security;
alter table public.fields enable row level security;
alter table public.project_integrations enable row level security;
alter table public.workspace_settings enable row level security;
alter table public.cycles enable row level security;
alter table public.releases enable row level security;
alter table public.release_approvers enable row level security;
alter table public.issues enable row level security;
alter table public.issue_events enable row level security;
alter table public.cycle_issues enable row level security;
alter table public.issue_links enable row level security;
alter table public.issue_dev_links enable row level security;
alter table public.issue_watchers enable row level security;
alter table public.comments enable row level security;
alter table public.comment_reactions enable row level security;
alter table public.attachments enable row level security;
alter table public.issue_web_links enable row level security;
alter table public.documents enable row level security;
alter table public.saved_filters enable row level security;
alter table public.saved_filter_pins enable row level security;
alter table public.project_filters enable row level security;
alter table public.todos enable row level security;
alter table public.todo_lists enable row level security;
alter table public.todo_places enable row level security;
alter table public.note_labels enable row level security;
alter table public.notes enable row level security;
-- No policies: only the google-calendar function (service role) touches it.
alter table public.calendar_connections enable row level security;
alter table public.notifications enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.test_cases enable row level security;
alter table public.test_results enable row level security;
alter table public.test_runs enable row level security;
alter table public.test_case_events enable row level security;
alter table public.api_tokens enable row level security;

-- People: everyone signed in sees the directory; admins manage it; you may
-- rename yourself (the guard keeps role, email and access admin-only).
create policy profiles_select on public.profiles for select to authenticated
  using ((select public.current_profile_id()) is not null);
create policy profiles_insert on public.profiles for insert to authenticated
  with check ((select public.is_admin()));
create policy profiles_update on public.profiles for update to authenticated
  using ((select public.is_admin()) or id = (select public.current_profile_id()))
  with check ((select public.is_admin()) or id = (select public.current_profile_id()));

create policy projects_select on public.projects for select to authenticated
  using (public.can_view_project(id));
create policy projects_update on public.projects for update to authenticated
  using (public.can_admin_project(id)) with check (public.can_admin_project(id));
create policy projects_delete on public.projects for delete to authenticated
  using ((select public.is_admin()));

create policy project_members_select on public.project_members for select to authenticated
  using (public.can_view_project(project_id));
create policy project_members_insert on public.project_members for insert to authenticated
  with check (public.can_admin_project(project_id));
create policy project_members_update on public.project_members for update to authenticated
  using (public.can_admin_project(project_id)) with check (public.can_admin_project(project_id));
create policy project_members_delete on public.project_members for delete to authenticated
  using (public.can_admin_project(project_id));

create policy project_statuses_select on public.project_statuses for select to authenticated
  using (public.can_view_project(project_id));
create policy project_statuses_insert on public.project_statuses for insert to authenticated
  with check (public.can_admin_project(project_id));
create policy project_statuses_update on public.project_statuses for update to authenticated
  using (public.can_admin_project(project_id)) with check (public.can_admin_project(project_id));
create policy project_statuses_delete on public.project_statuses for delete to authenticated
  using (public.can_admin_project(project_id));

create policy status_transitions_select on public.status_transitions for select to authenticated
  using (public.can_view_project(project_id));

create policy project_labels_select on public.project_labels for select to authenticated
  using (public.can_view_project(project_id));
create policy project_labels_delete on public.project_labels for delete to authenticated
  using (public.can_admin_project(project_id));

create policy board_columns_select on public.board_columns for select to authenticated
  using (public.can_view_project(project_id));
create policy board_columns_insert on public.board_columns for insert to authenticated
  with check (public.can_admin_project(project_id));
create policy board_columns_update on public.board_columns for update to authenticated
  using (public.can_admin_project(project_id)) with check (public.can_admin_project(project_id));
create policy board_columns_delete on public.board_columns for delete to authenticated
  using (public.can_admin_project(project_id));

create policy issue_types_select on public.issue_types for select to authenticated
  using ((select public.current_profile_id()) is not null);
create policy issue_types_insert on public.issue_types for insert to authenticated
  with check ((select public.is_admin()));
create policy issue_types_update on public.issue_types for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy issue_types_delete on public.issue_types for delete to authenticated
  using ((select public.is_admin()));

create policy fields_select on public.fields for select to authenticated
  using (public.can_view_project(project_id));
create policy fields_insert on public.fields for insert to authenticated
  with check (public.can_admin_project(project_id));
create policy fields_update on public.fields for update to authenticated
  using (public.can_admin_project(project_id)) with check (public.can_admin_project(project_id));
create policy fields_delete on public.fields for delete to authenticated
  using (public.can_admin_project(project_id));

create policy project_integrations_select on public.project_integrations for select to authenticated
  using (public.can_admin_project(project_id));
create policy project_integrations_insert on public.project_integrations for insert to authenticated
  with check (public.can_admin_project(project_id));
create policy project_integrations_update on public.project_integrations for update to authenticated
  using (public.can_admin_project(project_id)) with check (public.can_admin_project(project_id));

create policy workspace_settings_select on public.workspace_settings for select to authenticated
  using ((select public.is_admin()));
create policy workspace_settings_update on public.workspace_settings for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy cycles_select on public.cycles for select to authenticated
  using (public.can_view_project(project_id));
create policy cycles_update on public.cycles for update to authenticated
  using (public.can_manage_project(project_id)) with check (public.can_manage_project(project_id));

create policy releases_select on public.releases for select to authenticated
  using (public.can_view_project(project_id));
create policy releases_insert on public.releases for insert to authenticated
  with check (public.can_manage_project(project_id));
create policy releases_update on public.releases for update to authenticated
  using (public.can_manage_project(project_id)) with check (public.can_manage_project(project_id));
create policy releases_delete on public.releases for delete to authenticated
  using (public.can_manage_project(project_id));

create policy release_approvers_select on public.release_approvers for select to authenticated
  using (public.can_view_project((select r.project_id from public.releases r where r.id = release_id)));
create policy release_approvers_insert on public.release_approvers for insert to authenticated
  with check (public.can_manage_project((select r.project_id from public.releases r where r.id = release_id)));
create policy release_approvers_delete on public.release_approvers for delete to authenticated
  using (public.can_manage_project((select r.project_id from public.releases r where r.id = release_id)));

create policy issues_select on public.issues for select to authenticated
  using (public.can_view_project(project_id));
create policy issues_insert on public.issues for insert to authenticated
  with check (public.can_edit_project(project_id));
create policy issues_update on public.issues for update to authenticated
  using (public.can_edit_project(project_id)) with check (public.can_edit_project(project_id));
create policy issues_delete on public.issues for delete to authenticated
  using (public.can_manage_project(project_id));

create policy issue_events_select on public.issue_events for select to authenticated
  using (public.can_view_project(project_id));

create policy cycle_issues_select on public.cycle_issues for select to authenticated
  using (exists (select 1 from public.cycles c where c.id = cycle_id));

create policy issue_links_select on public.issue_links for select to authenticated
  using (public.can_view_issue(source_id) or public.can_view_issue(target_id));
create policy issue_links_insert on public.issue_links for insert to authenticated
  with check (public.can_edit_issue(source_id) and public.can_view_issue(target_id));
create policy issue_links_delete on public.issue_links for delete to authenticated
  using (public.can_edit_issue(source_id) or public.can_edit_issue(target_id));

create policy issue_dev_links_select on public.issue_dev_links for select to authenticated
  using (public.can_view_issue(issue_id));

-- Viewers may watch and comment; only you add or remove yourself.
create policy issue_watchers_select on public.issue_watchers for select to authenticated
  using (public.can_view_issue(issue_id));
create policy issue_watchers_insert on public.issue_watchers for insert to authenticated
  with check (profile_id = (select public.current_profile_id()) and public.can_view_issue(issue_id));
create policy issue_watchers_delete on public.issue_watchers for delete to authenticated
  using (profile_id = (select public.current_profile_id()));

create policy comments_select on public.comments for select to authenticated
  using (public.can_view_issue(issue_id));
create policy comments_insert on public.comments for insert to authenticated
  with check (public.can_view_issue(issue_id));
-- An admin edits anyone's comment (it stays its author's, marked edited); the time limit is comments_guard's.
create policy comments_update on public.comments for update to authenticated
  using (author_id = (select public.current_profile_id())
         or public.can_admin_project((select i.project_id from public.issues i where i.id = issue_id)))
  with check (author_id = (select public.current_profile_id())
              or public.can_admin_project((select i.project_id from public.issues i where i.id = issue_id)));
create policy comments_delete on public.comments for delete to authenticated
  using (author_id = (select public.current_profile_id())
         or public.can_manage_project((select i.project_id from public.issues i where i.id = issue_id)));

-- Anyone who reads the issue reacts; only you change or remove your reaction.
create policy comment_reactions_select on public.comment_reactions for select to authenticated
  using (public.can_view_issue(issue_id));
create policy comment_reactions_insert on public.comment_reactions for insert to authenticated
  with check (profile_id = (select public.current_profile_id()) and public.can_view_issue(issue_id));
create policy comment_reactions_update on public.comment_reactions for update to authenticated
  using (profile_id = (select public.current_profile_id()))
  with check (profile_id = (select public.current_profile_id()) and public.can_view_issue(issue_id));
create policy comment_reactions_delete on public.comment_reactions for delete to authenticated
  using (profile_id = (select public.current_profile_id()));

create policy attachments_select on public.attachments for select to authenticated
  using (public.can_view_issue(issue_id));
create policy attachments_insert on public.attachments for insert to authenticated
  with check (public.can_edit_issue(issue_id));
create policy attachments_delete on public.attachments for delete to authenticated
  using (uploaded_by = (select public.current_profile_id())
         or public.can_manage_project((select i.project_id from public.issues i where i.id = issue_id)));

-- The attachments bucket: whoever reads the issue reads its files, whoever
-- edits it adds them; an object goes only once no attachment names it.
insert into storage.buckets (id, name, public, file_size_limit)
values ('attachments', 'attachments', false, 26214400)
on conflict (id) do nothing;
create policy attachments_objects_select on storage.objects for select to authenticated
  using (bucket_id = 'attachments' and public.can_view_issue(public.attachment_object_issue(name)));
create policy attachments_objects_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and public.can_edit_issue(public.attachment_object_issue(name)));
create policy attachments_objects_delete on storage.objects for delete to authenticated
  using (bucket_id = 'attachments' and public.attachment_object_removable(name));

create policy documents_select on public.documents for select to authenticated
  using (public.can_view_project(project_id));
create policy documents_insert on public.documents for insert to authenticated
  with check (public.can_edit_project(project_id));
create policy documents_update on public.documents for update to authenticated
  using (public.can_edit_project(project_id)) with check (public.can_edit_project(project_id));
create policy documents_delete on public.documents for delete to authenticated
  using (created_by = (select public.current_profile_id()) or public.can_manage_project(project_id));

create policy issue_web_links_select on public.issue_web_links for select to authenticated
  using (public.can_view_issue(issue_id));
create policy issue_web_links_insert on public.issue_web_links for insert to authenticated
  with check (public.can_edit_issue(issue_id));
create policy issue_web_links_update on public.issue_web_links for update to authenticated
  using (public.can_edit_issue(issue_id)) with check (public.can_edit_issue(issue_id));
create policy issue_web_links_delete on public.issue_web_links for delete to authenticated
  using (created_by = (select public.current_profile_id())
         or public.can_manage_project((select i.project_id from public.issues i where i.id = issue_id)));

create policy saved_filters_select on public.saved_filters for select to authenticated
  using (owner_id = (select public.current_profile_id())
         or (visibility = 'people' and (select public.current_profile_id()) = any (shared_with))
         or (visibility = 'projects' and exists (select 1 from unnest(project_ids) p where public.can_view_project(p))));
create policy saved_filters_insert on public.saved_filters for insert to authenticated
  with check ((select public.current_profile_id()) is not null);
create policy saved_filters_update on public.saved_filters for update to authenticated
  using (owner_id = (select public.current_profile_id()))
  with check (owner_id = (select public.current_profile_id()));
create policy saved_filters_delete on public.saved_filters for delete to authenticated
  using (owner_id = (select public.current_profile_id()));

-- Your pins: private to you; only a filter you can read.
create policy saved_filter_pins_select on public.saved_filter_pins for select to authenticated
  using (profile_id = (select public.current_profile_id()));
create policy saved_filter_pins_insert on public.saved_filter_pins for insert to authenticated
  with check (profile_id = (select public.current_profile_id())
              and exists (select 1 from public.saved_filters f where f.id = filter_id));
create policy saved_filter_pins_update on public.saved_filter_pins for update to authenticated
  using (profile_id = (select public.current_profile_id()))
  with check (profile_id = (select public.current_profile_id()));
create policy saved_filter_pins_delete on public.saved_filter_pins for delete to authenticated
  using (profile_id = (select public.current_profile_id()));

-- A project's saved filters: a shared one is its creator's and the managers'
-- to change; sharing takes edit access.
create policy project_filters_select on public.project_filters for select to authenticated
  using (public.can_view_project(project_id)
         and (shared or created_by = (select public.current_profile_id())));
create policy project_filters_insert on public.project_filters for insert to authenticated
  with check (public.can_view_project(project_id)
              and (not shared or public.can_edit_project(project_id)));
create policy project_filters_update on public.project_filters for update to authenticated
  using (public.can_view_project(project_id)
         and (created_by = (select public.current_profile_id())
              or (shared and public.can_manage_project(project_id))))
  with check (public.can_view_project(project_id)
              and ((created_by = (select public.current_profile_id()) and (not shared or public.can_edit_project(project_id)))
                   or (shared and public.can_manage_project(project_id))));
create policy project_filters_delete on public.project_filters for delete to authenticated
  using (public.can_view_project(project_id)
         and (created_by = (select public.current_profile_id())
              or (shared and public.can_manage_project(project_id))));

-- Todo lists: read by their owner and the people on them, not by admins;
-- written by their owner.
create policy todo_lists_select on public.todo_lists for select to authenticated
  using (owner_id = (select public.current_profile_id())
         or shared_with @> array[(select public.current_profile_id())]);
create policy todo_lists_insert on public.todo_lists for insert to authenticated
  with check (owner_id = (select public.current_profile_id()));
create policy todo_lists_update on public.todo_lists for update to authenticated
  using (owner_id = (select public.current_profile_id()))
  with check (owner_id = (select public.current_profile_id()));
create policy todo_lists_delete on public.todo_lists for delete to authenticated
  using (owner_id = (select public.current_profile_id()));

-- Todos: read, changed and deleted by whoever is on their list, or in the
-- Inbox by their owner alone. The lists you can
-- read are the ones you're on, so these ask todo_lists rather than repeat its
-- rule.
create policy todos_select on public.todos for select to authenticated
  using ((list_id is null and owner_id = (select public.current_profile_id()))
         or list_id in (select l.id from public.todo_lists l));
create policy todos_insert on public.todos for insert to authenticated
  with check ((select public.current_profile_id()) is not null);
create policy todos_update on public.todos for update to authenticated
  using ((list_id is null and owner_id = (select public.current_profile_id()))
         or list_id in (select l.id from public.todo_lists l))
  with check ((list_id is null and owner_id = (select public.current_profile_id()))
              or list_id in (select l.id from public.todo_lists l));
create policy todos_delete on public.todos for delete to authenticated
  using ((list_id is null and owner_id = (select public.current_profile_id()))
         or list_id in (select l.id from public.todo_lists l));
create policy todo_places_select on public.todo_places for select to authenticated
  using (list_id in (select l.id from public.todo_lists l));

-- Notes and their labels: private to their owner, even from admins.
create policy note_labels_select on public.note_labels for select to authenticated
  using (owner_id = (select public.current_profile_id()));
create policy note_labels_insert on public.note_labels for insert to authenticated
  with check (owner_id = (select public.current_profile_id()));
create policy note_labels_update on public.note_labels for update to authenticated
  using (owner_id = (select public.current_profile_id()))
  with check (owner_id = (select public.current_profile_id()));
create policy note_labels_delete on public.note_labels for delete to authenticated
  using (owner_id = (select public.current_profile_id()));

create policy notes_select on public.notes for select to authenticated
  using (owner_id = (select public.current_profile_id()));
create policy notes_insert on public.notes for insert to authenticated
  with check (owner_id = (select public.current_profile_id()));
create policy notes_update on public.notes for update to authenticated
  using (owner_id = (select public.current_profile_id()))
  with check (owner_id = (select public.current_profile_id()));
create policy notes_delete on public.notes for delete to authenticated
  using (owner_id = (select public.current_profile_id()) and archived_at is not null);

create policy notifications_select on public.notifications for select to authenticated
  using (recipient_id = (select public.current_profile_id()));
create policy notifications_update on public.notifications for update to authenticated
  using (recipient_id = (select public.current_profile_id()))
  with check (recipient_id = (select public.current_profile_id()));
create policy notifications_delete on public.notifications for delete to authenticated
  using (recipient_id = (select public.current_profile_id()));

create policy push_subscriptions_select on public.push_subscriptions for select to authenticated
  using (profile_id = (select public.current_profile_id()));
create policy push_subscriptions_delete on public.push_subscriptions for delete to authenticated
  using (profile_id = (select public.current_profile_id()));

-- Test cases: whoever sees the project reads them; those who edit it write.
create policy test_cases_select on public.test_cases for select to authenticated
  using (public.can_view_project(project_id));
create policy test_cases_insert on public.test_cases for insert to authenticated
  with check (public.can_edit_project(project_id));
create policy test_cases_update on public.test_cases for update to authenticated
  using (public.can_edit_project(project_id)) with check (public.can_edit_project(project_id));
create policy test_cases_delete on public.test_cases for delete to authenticated
  using (public.can_edit_project(project_id));

create policy test_results_select on public.test_results for select to authenticated
  using (public.can_view_project(project_id));
create policy test_results_insert on public.test_results for insert to authenticated
  with check (public.can_edit_project(project_id));
-- Taking back a result you recorded (a slip): yours only.
create policy test_results_delete on public.test_results for delete to authenticated
  using (recorded_by = (select public.current_profile_id()) and public.can_edit_project(project_id));

-- Yours; a project's CI tokens to its admins.
create policy api_tokens_select on public.api_tokens for select to authenticated
  using (profile_id = (select public.current_profile_id())
         or (profile_id is null and public.can_admin_project(project_id)));

create policy test_runs_select on public.test_runs for select to authenticated
  using (public.can_view_project(project_id));
create policy test_runs_delete on public.test_runs for delete to authenticated
  using (public.can_manage_project(project_id));

create policy test_case_events_select on public.test_case_events for select to authenticated
  using (public.can_view_project(project_id));

-- Through the API nothing is deleted.
do $$
declare
  t text;
begin
  foreach t in array array['issues', 'comments', 'attachments', 'issue_web_links', 'documents', 'releases', 'release_approvers',
                           'saved_filters', 'project_filters', 'todos', 'todo_lists', 'notes', 'note_labels', 'notifications',
                           'push_subscriptions', 'test_cases', 'test_results', 'test_runs', 'project_labels'] loop
    execute format('create policy %I on public.%I as restrictive for delete to authenticated using (not (select public.via_api()))',
                   t || '_delete_not_via_api', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Realtime: the bell, the boards, the test sheet and todos update live (RLS still applies).
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table public.notifications, public.issues, public.test_cases,
  public.todos, public.todo_lists;
