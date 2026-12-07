-- Projects without kinds: every project has Triage and a Worklog, and
-- pushes work to a Board and/or Cycles, both features its admins turn on or
-- off (as are Tests now).
--
-- * Issues sit in one place: triage, worklog, board or cycle. What a member
--   adds waits in Triage (sub-tasks go with their parent); only admins and
--   managers move issues between places (issues_guard).
-- * Sprints are replaced by Linear-style cycles: back to back, each
--   projects.cycle_weeks long, made and moved on by cycles_sync (past,
--   current, one upcoming); open work rolls into the next. sprint_issues is
--   now cycle_issues.
-- * The board has its own columns (board_columns); each status sits in one
--   (or none). WIP limits move to the columns.
--
-- Not live yet, so nothing is kept for the previous build: sprints and their
-- history go; Kanban projects' issues move to their Board, Scrum projects'
-- to their Worklog.

-- Types
create type public.issue_place as enum ('triage', 'worklog', 'board', 'cycle');
create type public.cycle_state as enum ('upcoming', 'current', 'past');

-- Projects: features instead of kinds; cycle length.
alter table public.projects add column cycle_weeks smallint not null default 2 check (cycle_weeks between 1 and 8);
alter table public.projects drop constraint projects_disabled_features_check;
update public.projects
   set disabled_features = array(select f from unnest(disabled_features) f where f <> 'issues')
                           || case when kind = 'kanban' then array['cycles'] else '{}'::text[] end;
alter table public.projects add constraint projects_disabled_features_check check (
  disabled_features <@ array['board', 'cycles', 'timeline', 'calendar', 'issues', 'tests', 'releases', 'docs']);
alter table public.project_integrations drop constraint project_integrations_chat_events_check;
update public.project_integrations
   set chat_events = array(select case f when 'sprint_started' then 'cycle_started'
                                         when 'sprint_completed' then 'cycle_completed' else f end
                             from unnest(chat_events) f);
alter table public.project_integrations
  alter column chat_events set default '{issue_created,status_changed,comment_added,cycle_started,cycle_completed,release_released}',
  add constraint project_integrations_chat_events_check check (chat_events <@ array['issue_created', 'status_changed',
    'issue_assigned', 'comment_added', 'cycle_started', 'cycle_completed', 'release_released']);

-- Board columns: one per status to start with, carrying its WIP limit.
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

alter table public.project_statuses add column column_id uuid references public.board_columns (id) on delete set null;
with made as (
  insert into public.board_columns (id, project_id, name, position, wip_limit)
  select gen_random_uuid(), s.project_id, s.name, s.position, s.wip_limit from public.project_statuses s
  returning id, project_id, position
)
update public.project_statuses s set column_id = m.id
  from made m where m.project_id = s.project_id and m.position = s.position;
alter table public.project_statuses drop column wip_limit;

-- Cycles.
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

-- Issues: a place instead of a sprint.
alter table public.issues add column place public.issue_place, add column cycle_id uuid references public.cycles (id);
alter table public.issues disable trigger user;
update public.issues i
   set place = case when p.kind = 'kanban' and t.level <> 'epic' then 'board' else 'worklog' end::public.issue_place
  from public.projects p, public.issue_types t
 where p.id = i.project_id and t.id = i.type_id;
alter table public.issues enable trigger user;
alter table public.issues alter column place set not null,
  add constraint issues_place_cycle_check check ((place = 'cycle') = (cycle_id is not null));
create index issues_place_idx on public.issues (project_id, place);
create index issues_cycle_idx on public.issues (cycle_id);
delete from public.issue_events where field = 'sprint';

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

-- Sprints go.
drop function public.sprint_start(uuid, date, date, text, text);
drop function public.sprint_complete(uuid, uuid);
drop table public.sprint_issues;
alter table public.issues drop column sprint_id;
drop table public.sprints;
drop function public.sprints_guard();
drop type public.sprint_state;
drop function public.project_create(text, text, public.project_kind, public.project_visibility, text);
alter table public.projects drop column kind;
drop type public.project_kind;

-- Functions.
create or replace function public.projects_guard()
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

create or replace function public.project_statuses_guard()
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
    return old;
  end if;
  new.name := trim(new.name);
  return new;
end;
$$;

create or replace function public.issues_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_project      public.projects;
  v_level        public.issue_level;
  v_parent       public.issues;
  v_parent_level public.issue_level;
  v_category     public.status_category;
  v_old_category public.status_category;
  -- cycles_sync rolling work over, or the service role: not a person's move.
  v_system       boolean := auth.uid() is null or current_setting('app.cycle_sync', true) = 'on';
  v_reopened     boolean := false;
begin
  if tg_op = 'INSERT' then
    select * into v_project from public.projects where id = new.project_id for update;
    if not found then
      raise exception 'That project does not exist.' using errcode = '23503';
    end if;
    update public.projects set issue_counter = issue_counter + 1
     where id = new.project_id returning issue_counter into new.number;
    new.key := v_project.key || '-' || new.number;
    new.created_by := public.current_profile_id();
    new.reporter_id := coalesce(new.reporter_id, new.created_by);
    new.created_at := now();
    new.updated_at := now();
    if new.status_id is null then
      select id into new.status_id from public.project_statuses
       where project_id = new.project_id and category = 'todo' order by position limit 1;
    end if;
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
  end if;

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

  -- Where it sits. A sub-task goes where its parent goes. Otherwise admins
  -- and managers decide: what anyone else adds waits in Triage, and only
  -- they move an issue between Triage, the Worklog, the Board and cycles.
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
       and ((tg_op = 'INSERT' and new.place <> 'triage')
            or (tg_op = 'UPDATE' and (new.place, new.cycle_id) is distinct from (old.place, old.cycle_id)))
       and not public.can_manage_project(new.project_id) then
      raise exception 'Only the project''s admins and managers move issues out of Triage or plan them.'
        using errcode = '42501';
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
    if not exists (select 1 from public.cycles
                    where id = new.cycle_id and project_id = new.project_id and state <> 'past') then
      raise exception 'That cycle is finished or not in this project.' using errcode = '23514';
    end if;
  end if;

  if new.release_id is not null and (tg_op = 'INSERT' or new.release_id is distinct from old.release_id)
     and not exists (select 1 from public.releases where id = new.release_id and project_id = new.project_id) then
    raise exception 'That release is not in this project.' using errcode = '23514';
  end if;

  if new.assignee_id is not null and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id)
     and coalesce(public.role_in_project(new.assignee_id, new.project_id) in ('admin', 'manager', 'member'), false) = false then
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

  if v_category = 'done' then
    new.resolved_at := case when tg_op = 'UPDATE' and old.resolved_at is not null then old.resolved_at else now() end;
  else
    new.resolved_at := null;
  end if;

  -- Reordering alone isn't an update anyone needs to hear about.
  if tg_op = 'UPDATE' and (new.type_id, new.status_id, new.title, new.description, new.priority, new.assignee_id,
                           new.reporter_id, new.parent_id, new.place, new.cycle_id, new.release_id, new.story_points,
                           new.start_date, new.due_date, new.labels, new.custom, new.flag_reason)
      is distinct from (old.type_id, old.status_id, old.title, old.description, old.priority, old.assignee_id,
                        old.reporter_id, old.parent_id, old.place, old.cycle_id, old.release_id, old.story_points,
                        old.start_date, old.due_date, old.labels, old.custom, old.flag_reason) then
    new.updated_at := now();
  elsif tg_op = 'UPDATE' then
    new.updated_at := old.updated_at;
  end if;
  return new;
end;
$$;

create or replace function public.issues_after_write()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_name   text;
  v_status text;
  w        uuid;
  v_event  uuid;
  -- Who this save notifies, gathered and written at the end in one go.
  v_to     uuid[] := '{}';
  v_kinds  public.notification_kind[] := '{}';
begin
  -- Rows touched while their project is being deleted: nothing to record.
  if not exists (select 1 from public.projects where id = new.project_id) then
    return null;
  end if;

  if new.reporter_id is not null then
    insert into public.issue_watchers values (new.id, new.reporter_id) on conflict do nothing;
  end if;
  if new.assignee_id is not null then
    insert into public.issue_watchers values (new.id, new.assignee_id) on conflict do nothing;
  end if;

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

  if new.status_id <> old.status_id then
    select name into v_status from public.project_statuses where id = new.status_id;
    insert into public.issue_events (issue_id, project_id, actor_id, field, from_value, to_value, from_id, to_id)
    values (new.id, new.project_id, public.current_profile_id(), 'status',
            (select name from public.project_statuses where id = old.status_id), v_status,
            old.status_id, new.status_id)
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
      perform public.chat_notify(new.project_id, 'issue_assigned', jsonb_build_object('issue_id', new.id));
    end if;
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

-- The only way a project is made: a workspace admin, with the default
-- workflow (a board column for each status), the creator as its admin, and
-- the features it starts without.
create function public.project_create(
  p_key text, p_name text, p_visibility public.project_visibility default 'private',
  p_description text default '', p_disabled_features text[] default '{}')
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

-- A place in words, as history shows it.
create function public.issue_place_label(p_place public.issue_place)
returns text language sql immutable set search_path = '' as $$
  select case p_place when 'triage' then 'Triage' when 'worklog' then 'Worklog'
                      when 'board' then 'Board' else 'Cycle' end;
$$;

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

create trigger board_columns_guard
  before insert or update on public.board_columns
  for each row execute function public.board_columns_guard();

create trigger cycles_guard
  before update on public.cycles
  for each row execute function public.cycles_guard();

revoke execute on function
  public.project_create(text, text, public.project_visibility, text, text[]),
  public.board_columns_guard(), public.board_columns_reorder(uuid, uuid[]), public.cycles_guard(),
  public.issue_place_label(public.issue_place), public.cycles_sync(uuid), public.cycles_sync_all()
  from public, anon, authenticated;
grant execute on function
  public.project_create(text, text, public.project_visibility, text, text[]),
  public.board_columns_reorder(uuid, uuid[]), public.cycles_sync(uuid), public.cycles_sync_all()
  to authenticated;

-- Grants.
revoke all on public.board_columns, public.cycles, public.cycle_issues from anon, authenticated;
grant update (cycle_weeks) on public.projects to authenticated;
grant insert (column_id), update (column_id) on public.project_statuses to authenticated;
-- Positions only through board_columns_reorder.
grant select, delete on public.board_columns to authenticated;
grant insert (project_id, name, wip_limit) on public.board_columns to authenticated;
grant update (name, wip_limit) on public.board_columns to authenticated;
-- Made, dated and moved on only by cycles_sync; managers name them.
grant select on public.cycles to authenticated;
grant update (name, goal) on public.cycles to authenticated;
grant insert (place, cycle_id), update (place, cycle_id) on public.issues to authenticated;
grant select on public.cycle_issues to authenticated;

-- Row level security.
alter table public.board_columns enable row level security;
alter table public.cycles enable row level security;
alter table public.cycle_issues enable row level security;
create policy board_columns_select on public.board_columns for select to authenticated
  using (public.can_view_project(project_id));
create policy board_columns_insert on public.board_columns for insert to authenticated
  with check (public.can_admin_project(project_id));
create policy board_columns_update on public.board_columns for update to authenticated
  using (public.can_admin_project(project_id)) with check (public.can_admin_project(project_id));
create policy board_columns_delete on public.board_columns for delete to authenticated
  using (public.can_admin_project(project_id));
create policy cycles_select on public.cycles for select to authenticated
  using (public.can_view_project(project_id));
create policy cycles_update on public.cycles for update to authenticated
  using (public.can_manage_project(project_id)) with check (public.can_manage_project(project_id));
create policy cycle_issues_select on public.cycle_issues for select to authenticated
  using (exists (select 1 from public.cycles c where c.id = cycle_id));
