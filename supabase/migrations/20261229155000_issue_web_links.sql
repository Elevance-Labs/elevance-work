-- Web links on an issue: any page's address, with an optional title and the
-- site's icon. (issue_links joins two issues; documents are Google files.)
--
-- The app suggests the title and gets the icon from the `link-preview` Edge
-- Function, which reads the page. The icon is kept as a small data: image, so
-- showing an issue asks nothing of other sites. Whoever edits the issue adds
-- and changes links; who added one, or a manager, removes it.
create table public.issue_web_links (
  id         uuid primary key default gen_random_uuid(),
  issue_id   uuid not null references public.issues (id) on delete cascade,
  url        text not null check (length(url) <= 2048 and url ~ '^https?://[^\s]+$'),
  title      text check (length(title) between 1 and 200),
  icon       text check (length(icon) <= 90000
                         and icon ~ '^data:image/(png|gif|jpeg|webp|x-icon|svg\+xml);base64,[A-Za-z0-9+/]+=*$'),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index issue_web_links_issue_idx on public.issue_web_links (issue_id);

create function public.issue_web_links_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and auth.uid() is not null then
    new.created_by := public.current_profile_id();
  end if;
  new.title := nullif(trim(new.title), '');
  return new;
end;
$$;
revoke execute on function public.issue_web_links_stamp() from public, anon, authenticated;

create trigger issue_web_links_stamp
  before insert or update on public.issue_web_links
  for each row execute function public.issue_web_links_stamp();

alter table public.issue_web_links enable row level security;
revoke all on public.issue_web_links from anon, authenticated;
grant select, delete on public.issue_web_links to authenticated;
grant insert (issue_id, url, title, icon) on public.issue_web_links to authenticated;
grant update (url, title, icon) on public.issue_web_links to authenticated;

create policy issue_web_links_select on public.issue_web_links for select to authenticated
  using (public.can_view_issue(issue_id));
create policy issue_web_links_insert on public.issue_web_links for insert to authenticated
  with check (public.can_edit_issue(issue_id));
create policy issue_web_links_update on public.issue_web_links for update to authenticated
  using (public.can_edit_issue(issue_id)) with check (public.can_edit_issue(issue_id));
create policy issue_web_links_delete on public.issue_web_links for delete to authenticated
  using (created_by = (select public.current_profile_id())
         or public.can_manage_project((select i.project_id from public.issues i where i.id = issue_id)));
