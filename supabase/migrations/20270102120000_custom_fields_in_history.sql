-- Changes to an issue's custom fields are kept in its history.
--
-- issues_after_write recorded every built-in field but never looked at
-- `custom`. It now writes one entry per custom field changed, as
-- `custom:<the field's name>`, its values in words (custom_value_label). What
-- changed before this can't be recovered. The previous build keeps working:
-- it shows the entry under that raw name.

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
revoke execute on function public.custom_value_label(public.field_kind, jsonb) from public, anon, authenticated;

create or replace function public.issues_after_write()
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
