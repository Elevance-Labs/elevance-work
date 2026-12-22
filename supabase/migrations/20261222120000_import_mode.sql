-- Import mode, for bringing work over from Jira (scripts/jira-import).
--
-- public.importing() is true only in a session with nobody signed in (the
-- service role or a direct connection) that set app.importing = 'on'. No
-- client can be in that state: PostgREST sets no such setting and a signed-in
-- request always has auth.uid(). While it is on:
--   * issues keep their own number (the counter is raised to it), creation
--     and update times, creator, and the time they were resolved; they may sit
--     in a past cycle, and keep an assignee who has since left;
--   * comments keep their author and dates; links and releases their maker
--     (and a release its release time);
--   * the after-write triggers write no history and add no watchers (the
--     import brings its own), and nothing is sent: notify_people, chat_notify,
--     workspace_chat_notify and call_function do nothing.
-- Every other rule (hierarchy, statuses, places, custom fields, labels) still
-- applies. Outside an import nothing changes.

create function public.importing()
returns boolean language sql stable set search_path = '' as $$
  select auth.uid() is null and coalesce(current_setting('app.importing', true), '') = 'on';
$$;

revoke execute on function public.importing() from public, anon, authenticated;

create or replace function public.notify_people(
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

create or replace function public.chat_notify(p_project uuid, p_event text, p_body jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.importing() and exists (select 1 from public.project_integrations
              where project_id = p_project and chat_webhook_url is not null and p_event = any (chat_events)) then
    perform public.call_function('notify-chat', p_body || jsonb_build_object('event', p_event));
  end if;
end;
$$;

create or replace function public.workspace_chat_notify(p_event text, p_body jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.importing() and exists (select 1 from public.workspace_settings
              where chat_webhook_url is not null and p_event = any (chat_events)) then
    perform public.call_function('notify-chat', p_body || jsonb_build_object('event', p_event, 'workspace', true));
  end if;
end;
$$;

create or replace function public.call_function(p_name text, p_body jsonb)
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

create or replace function public.comments_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and public.importing() then
    -- An import keeps the comment's own author and dates.
    return new;
  elsif tg_op = 'INSERT' then
    new.author_id := public.current_profile_id();
    new.created_at := now();
    new.edited_at := null;
  else
    if new.issue_id <> old.issue_id or new.author_id is distinct from old.author_id then
      raise exception 'A comment stays on its issue and with its author.' using errcode = '42501';
    end if;
    new.edited_at := now();
  end if;
  return new;
end;
$$;

create or replace function public.comments_after_write()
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

create or replace function public.issue_links_stamp()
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

create or replace function public.releases_guard()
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
