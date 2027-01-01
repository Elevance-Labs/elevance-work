-- An issue can't be closed while it's flagged or has sub-tasks still open.
--
-- issues_guard refuses moving it to a done status until its flag is removed
-- (the same save may do it) and its sub-tasks are closed, and says which are
-- in the way. An epic's issues aren't sub-tasks: they don't hold it. What is
-- closed already stays so, and an import closes what was closed. The previous
-- build keeps working: it shows the refusal where the new one asks first.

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
