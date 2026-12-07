-- A workflow builder: a project's admins may restrict which status an issue
-- can move to from each status (Settings → Workflow). Open (any to any) is
-- still the default. The allowed moves live in status_transitions, saved all
-- at once by project_workflow_save, and issues_guard refuses any other move
-- while the project's workflow is restricted.
--
-- Also fixes issues_guard's test for cycles_sync's own moves: in a session
-- that never synced, the setting is null, which skipped the place and
-- workflow checks; now it counts as unset.

alter table public.projects add column restricted_workflow boolean not null default false;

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

revoke all on public.status_transitions from anon, authenticated;
-- Written only by project_workflow_save.
grant select on public.status_transitions to authenticated;
alter table public.status_transitions enable row level security;
create policy status_transitions_select on public.status_transitions for select to authenticated
  using (public.can_view_project(project_id));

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

revoke execute on function public.project_workflow_save(uuid, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.project_workflow_save(uuid, boolean, jsonb) to authenticated;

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
  -- (The setting is unset, so null, in a session that never synced.)
  v_system       boolean := auth.uid() is null or coalesce(current_setting('app.cycle_sync', true), '') = 'on';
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
  -- A restricted workflow allows only its own moves.
  if tg_op = 'UPDATE' and new.status_id <> old.status_id and v_project.restricted_workflow and not v_system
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
