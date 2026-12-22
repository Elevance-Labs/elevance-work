-- Saved filters say who sees them, and issues can be filtered by epic.
--
-- saved_filters.visibility replaces "shared with everyone": private (its
-- owner), people (the ones named in shared_with) or projects (whoever can see
-- a project the filter names: project_ids, taken from the filter itself by
-- the trigger, and only projects its owner can see). Pins stay each person's
-- own.
--
-- `shared` stays for the previous build, which reads it for the icon and
-- still inserts it: it now only says "not private", and a filter that build
-- shares goes to the filter's projects or, naming none, to everyone active.
-- Filters already shared move the same way. To be dropped later.
--
-- epic_id(issues): the epic an issue is under (its parent, or a sub-task's
-- parent's parent), as a computed column the issue list selects and filters by.

create type public.filter_visibility as enum ('private', 'people', 'projects');

alter table public.saved_filters
  add column visibility public.filter_visibility not null default 'private',
  add column shared_with uuid[] not null default '{}',
  add column project_ids uuid[] not null default '{}';

create function public.filter_projects(p_query jsonb, p_owner uuid)
returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(p.id order by p.id), '{}') from public.projects p
   where jsonb_typeof(p_query -> 'projects') = 'array' and (p_query -> 'projects') ? p.id::text
     and public.role_in_project(p_owner, p.id) is not null;
$$;

create or replace function public.saved_filters_stamp()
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

update public.saved_filters set visibility = 'projects'
 where shared and public.filter_projects(query, owner_id) <> '{}';
update public.saved_filters set visibility = 'people', shared_with = array(select id from public.profiles where active)
 where shared and visibility = 'private';

drop policy saved_filters_select on public.saved_filters;
create policy saved_filters_select on public.saved_filters for select to authenticated
  using (owner_id = (select public.current_profile_id())
         or (visibility = 'people' and (select public.current_profile_id()) = any (shared_with))
         or (visibility = 'projects' and exists (select 1 from unnest(project_ids) p where public.can_view_project(p))));

-- Security invoker: the issues policy decides, as for the issue itself.
create function public.epic_id(p_issue public.issues)
returns uuid language sql stable set search_path = '' as $$
  select case t.level when 'epic' then p.id when 'standard' then p.parent_id end
    from public.issues p join public.issue_types t on t.id = p.type_id
   where p.id = p_issue.parent_id;
$$;

revoke execute on function public.filter_projects(jsonb, uuid), public.epic_id(public.issues)
  from public, anon, authenticated;
grant execute on function public.epic_id(public.issues) to authenticated;

-- project_ids and shared are the trigger's.
revoke update (shared) on public.saved_filters from authenticated;
grant insert (visibility, shared_with) on public.saved_filters to authenticated;
grant update (visibility, shared_with) on public.saved_filters to authenticated;
