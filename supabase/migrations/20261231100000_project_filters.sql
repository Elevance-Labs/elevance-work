-- Filters saved from a project's Worklog, Board and Cycles: one set per
-- project, usable on all three. (saved_filters are the Issues page's: they
-- span projects, hold its own filter's form, and pin to the navigation.)
--
-- A shared one is for everyone who sees the project, a private one only for
-- whoever saved it. Its creator changes and deletes it; a shared one,
-- managers too. Sharing takes edit access. New table only: the previous
-- build doesn't know it.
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
revoke execute on function public.project_filters_stamp() from public, anon, authenticated;

create trigger project_filters_stamp
  before insert or update on public.project_filters
  for each row execute function public.project_filters_stamp();

alter table public.project_filters enable row level security;
revoke all on public.project_filters from anon, authenticated;
grant select, delete on public.project_filters to authenticated;
grant insert (project_id, name, query, shared) on public.project_filters to authenticated;
grant update (name, query, shared) on public.project_filters to authenticated;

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
create policy project_filters_delete_not_via_api on public.project_filters as restrictive for delete to authenticated
  using (not (select public.via_api()));
