-- How old an issue is, two ways, for the issue view, the lists and filters:
--
-- * issues.active_since: since when it has been on the Board or in a cycle
--   that had begun. A rollover doesn't start it again; being sent back to
--   Triage or the Worklog clears it, until it's planned again. Null too while
--   its first cycle is still upcoming.
-- * issues.status_since: since when it has the status it shows; in Triage or
--   the Worklog, where work has none, since it waits there.
--
-- Both are issues_guard's to stamp and never a client's to write. The issues
-- there are get theirs from their history (issue_ages_from_history, which an
-- import runs too). New columns only, so the previous build keeps working.

alter table public.issues
  add column active_since timestamptz,
  add column status_since timestamptz not null default now();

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

create or replace function public.cycles_sync(p_project uuid)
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

revoke execute on function public.issue_ages_from_history(uuid) from public, anon, authenticated;

select public.issue_ages_from_history();
