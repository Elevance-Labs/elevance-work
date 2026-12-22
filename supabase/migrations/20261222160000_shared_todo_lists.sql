-- Shared todo lists, in place of people on a single todo.
--
-- A list can be shared: its owner adds people (todo_lists.shared_with), who
-- see the whole list, add to it and change what's on it. Only the owner
-- renames, shares or deletes it; anyone else leaves it with todo_list_leave.
-- A todo now sits in one list for everybody (todos.list_id; none: the Inbox
-- of whoever added it) and may be assigned to one person on that list
-- (todos.assignee_id). A todo on no list, or on one that isn't shared, is
-- its owner's alone.
--
-- todos_guard keeps a todo's owner on its list: taken out of it, or its
-- owner no longer on it, it becomes the mover's, or the list owner's. Only
-- whoever added a todo and the list's owner take it out or delete it.
-- Someone taken off a list is unassigned from its todos.
--
-- What's there now: a todo stays in the list its creator filed it in. One
-- with other people on it goes to a new list shared with the same people
-- ("With Omar Farooq"), one per creator and set of people, unassigned, so
-- nobody loses sight of anything.
--
-- For the previous build, to be dropped later: todos.shared_with (always
-- empty; putting people in it is refused, saying why), todo_leave (refused
-- too), todo_move (sets list_id) and todo_places (a copy of list_id by
-- trigger, one row per todo, read by whoever is on the list).

alter table public.todo_lists add column shared_with uuid[] not null default '{}';
alter table public.todos
  add column list_id uuid references public.todo_lists (id) on delete set null,
  add column assignee_id uuid references public.profiles (id) on delete set null;
create index todos_list_idx on public.todos (list_id);
drop index public.todos_shared_with_idx;

-- ---------------- what's there now ----------------
update public.todos t set list_id = p.list_id
  from public.todo_places p where p.todo_id = t.id and p.profile_id = t.owner_id;

-- It stamps the owner from who's signed in: nobody is.
alter table public.todo_lists disable trigger todo_lists_stamp;
do $$
declare
  r record;
  v_name text;
  v_base text;
  v_n int;
  v_list uuid;
begin
  for r in
    select s.owner_id, s.people, array_agg(s.id) as todos
      from (select t.id, t.owner_id, array(
              select p.id from public.profiles p where p.id = any (t.shared_with) and p.active and p.id <> t.owner_id order by p.id) as people
              from public.todos t where t.shared_with <> '{}') s
     where s.people <> '{}'
     group by s.owner_id, s.people
  loop
    select 'With ' || string_agg(full_name, ', ' order by full_name) into v_base from public.profiles where id = any (r.people);
    v_name := trim(left(v_base, 60));
    v_n := 1;
    while exists (select 1 from public.todo_lists where owner_id = r.owner_id and lower(name) = lower(v_name)) loop
      v_n := v_n + 1;
      v_name := trim(left(v_base, 55)) || ' ' || v_n;
    end loop;
    insert into public.todo_lists (owner_id, name, shared_with) values (r.owner_id, v_name, r.people) returning id into v_list;
    update public.todos set list_id = v_list where id = any (r.todos);
  end loop;
end;
$$;
alter table public.todo_lists enable trigger todo_lists_stamp;
update public.todos set shared_with = '{}' where shared_with <> '{}';

delete from public.todo_places;
insert into public.todo_places (todo_id, profile_id, list_id)
  select t.id, l.owner_id, l.id from public.todos t join public.todo_lists l on l.id = t.list_id;

-- ---------------- rules ----------------
create function public.on_todo_list(p_list uuid, p_profile uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.todo_lists l
                  where l.id = p_list and (l.owner_id = p_profile or l.shared_with @> array[p_profile]));
$$;

create or replace function public.todos_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := public.current_profile_id();
  v_moved boolean := tg_op = 'INSERT' or new.list_id is distinct from old.list_id;
  v_from uuid;
begin
  if tg_op = 'INSERT' then
    new.owner_id := v_me;
  elsif v_moved then
    new.owner_id := old.owner_id;
    -- Null when it was on no list, or its list was just deleted: then it
    -- goes back to the Inbox of whoever added it.
    select owner_id into v_from from public.todo_lists where id = old.list_id;
    if v_from is not null and v_me is not null and v_me not in (v_from, old.owner_id) then
      raise exception 'Only whoever added a todo, or the list''s owner, can take it off the list.' using errcode = '42501';
    end if;
    if (new.list_id is null and v_from is not null)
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

create or replace function public.todo_leave(p_todo uuid)
returns void language plpgsql set search_path = '' as $$
begin
  raise exception 'Todos are now shared through lists. Reload to update the app, then leave the list.' using errcode = '22023';
end;
$$;

create or replace function public.todo_lists_stamp()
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

create function public.todo_lists_people_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_off uuid[] := array(select unnest(old.shared_with) except select unnest(new.shared_with));
begin
  update public.todos
     set assignee_id = case when assignee_id = any (v_off) then null else assignee_id end,
         owner_id = case when owner_id = any (v_off) then new.owner_id else owner_id end
   where list_id = new.id and (assignee_id = any (v_off) or owner_id = any (v_off));
  return null;
end;
$$;

create trigger todo_lists_people_changed
  after update on public.todo_lists
  for each row when (old.shared_with is distinct from new.shared_with)
  execute function public.todo_lists_people_changed();

create function public.todo_list_leave(p_list uuid)
returns void language sql security definer set search_path = '' as $$
  update public.todo_lists set shared_with = array_remove(shared_with, public.current_profile_id())
   where id = p_list and shared_with @> array[public.current_profile_id()];
$$;

create or replace function public.todo_move(p_todo uuid, p_list uuid)
returns void language plpgsql set search_path = '' as $$
begin
  update public.todos set list_id = p_list where id = p_todo;
  if not found then
    raise exception 'You can''t move that todo.' using errcode = '42501';
  end if;
end;
$$;

revoke execute on function public.on_todo_list(uuid, uuid), public.todos_copy_place(), public.todo_lists_people_changed(),
  public.todo_list_leave(uuid) from public, anon, authenticated;
grant execute on function public.todo_list_leave(uuid) to authenticated;

grant insert (list_id, assignee_id) on public.todos to authenticated;
grant update (list_id, assignee_id) on public.todos to authenticated;
grant insert (shared_with) on public.todo_lists to authenticated;
grant update (shared_with) on public.todo_lists to authenticated;

-- ---------------- who reads and writes ----------------
-- The lists you can read are the ones you're on, so the todos' policies ask
-- todo_lists rather than repeat its rule.
drop policy todo_lists_select on public.todo_lists;
create policy todo_lists_select on public.todo_lists for select to authenticated
  using (owner_id = (select public.current_profile_id())
         or shared_with @> array[(select public.current_profile_id())]);

drop policy todos_select on public.todos;
drop policy todos_update on public.todos;
drop policy todos_delete on public.todos;
create policy todos_select on public.todos for select to authenticated
  using ((list_id is null and owner_id = (select public.current_profile_id()))
         or list_id in (select l.id from public.todo_lists l));
create policy todos_update on public.todos for update to authenticated
  using ((list_id is null and owner_id = (select public.current_profile_id()))
         or list_id in (select l.id from public.todo_lists l))
  with check ((list_id is null and owner_id = (select public.current_profile_id()))
              or list_id in (select l.id from public.todo_lists l));
create policy todos_delete on public.todos for delete to authenticated
  using (owner_id = (select public.current_profile_id())
         or list_id in (select l.id from public.todo_lists l where l.owner_id = (select public.current_profile_id())));

drop policy todo_places_select on public.todo_places;
create policy todo_places_select on public.todo_places for select to authenticated
  using (list_id in (select l.id from public.todo_lists l));

-- A shared list open on two screens stays the same on both (RLS applies).
alter publication supabase_realtime add table public.todos, public.todo_lists;
