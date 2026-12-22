-- Everyone on a shared todo list adds people to it, and deletes or moves any
-- of its todos; and people are told when a list is shared with them or a todo
-- is assigned to them.
--
-- Adding goes through todo_list_add_people, since writing the list itself
-- stays its owner's (its name, colour, taking people off, deleting it).
-- A todo moved off a shared list to an Inbox, or to a list its owner isn't
-- on, becomes the mover's, as before.
--
-- Two notification kinds: list_shared and todo_assigned, with the list and
-- the todo they are about (gone with either) and its name in detail. The
-- previous build shows them as "Something changed".

alter type public.notification_kind add value 'list_shared';
alter type public.notification_kind add value 'todo_assigned';

alter table public.notifications
  add column list_id uuid references public.todo_lists (id) on delete cascade,
  add column todo_id uuid references public.todos (id) on delete cascade;

-- ---------------- anyone on the list ----------------
create or replace function public.todos_guard()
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

drop policy todos_delete on public.todos;
create policy todos_delete on public.todos for delete to authenticated
  using ((list_id is null and owner_id = (select public.current_profile_id()))
         or list_id in (select l.id from public.todo_lists l));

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

-- ---------------- telling people ----------------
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

create or replace function public.todo_lists_people_changed()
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

drop trigger todo_lists_people_changed on public.todo_lists;
create trigger todo_lists_people_changed
  after insert or update on public.todo_lists
  for each row execute function public.todo_lists_people_changed();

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

revoke execute on function public.todo_list_add_people(uuid, uuid[]), public.todos_tell_assignee(),
  public.notify_todo_people(uuid[], public.notification_kind, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.todo_list_add_people(uuid, uuid[]) to authenticated;
