-- A project's labels, as a list of its own.
--
-- Labels are free text on each issue, so nothing could suggest them, and one
-- taken off its last issue was gone. Each project now keeps the labels its
-- issues have had: saving an issue adds its new ones, the Labels field suggests
-- them and an admin deletes unused ones (unused_labels) in Settings > Data. The
-- issues themselves are unchanged, and so is how the previous build saves them.

-- The labels a project's issues have had, so one no issue has any more is
-- still suggested, until an admin deletes it. Written only by saving an issue
-- (issues_remember_labels); deleted only once unused (project_labels_guard).
create table public.project_labels (
  project_id uuid not null references public.projects (id) on delete cascade,
  name       text not null,
  created_at timestamptz not null default now(),
  primary key (project_id, name)
);

create function public.issues_remember_labels()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.project_labels (project_id, name)
  select new.project_id, l from unnest(new.labels) l
  on conflict do nothing;
  return null;
end;
$$;
create trigger issues_remember_labels
  after insert or update of labels on public.issues
  for each row when (new.labels <> '{}') execute function public.issues_remember_labels();

create function public.project_labels_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- The project going takes its labels, used or not.
  if exists (select 1 from public.projects where id = old.project_id)
     and exists (select 1 from public.issues where project_id = old.project_id and labels @> array[old.name]) then
    raise exception 'The label % is on an issue: only unused labels can be deleted.', old.name using errcode = '23514';
  end if;
  return old;
end;
$$;
create trigger project_labels_guard
  before delete on public.project_labels
  for each row execute function public.project_labels_guard();

-- A project's labels that no issue has any more: what its admins may delete.
create function public.unused_labels(p_project uuid)
returns setof text language sql stable security definer set search_path = '' as $$
  select l.name from public.project_labels l
   where l.project_id = p_project and public.can_admin_project(p_project)
     and not exists (select 1 from public.issues i where i.project_id = p_project and i.labels @> array[l.name])
   order by l.name;
$$;

revoke execute on function public.issues_remember_labels(), public.project_labels_guard(), public.unused_labels(uuid)
  from public, anon, authenticated;
grant execute on function public.unused_labels(uuid) to authenticated;

alter table public.project_labels enable row level security;
revoke all on public.project_labels from anon, authenticated;
grant select, delete on public.project_labels to authenticated;

create policy project_labels_select on public.project_labels for select to authenticated
  using (public.can_view_project(project_id));
create policy project_labels_delete on public.project_labels for delete to authenticated
  using (public.can_admin_project(project_id));
create policy project_labels_delete_not_via_api on public.project_labels as restrictive for delete to authenticated
  using (not (select public.via_api()));

-- The labels in use today.
insert into public.project_labels (project_id, name)
select distinct i.project_id, l from public.issues i, unnest(i.labels) l
on conflict do nothing;
