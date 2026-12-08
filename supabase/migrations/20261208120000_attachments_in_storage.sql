-- Google Drive is gone from the app: issue files live in Supabase Storage
-- (a private `attachments` bucket), and docs are only links people paste
-- (the Docs tab's New opens Google's own "new file" page).
--
-- attachments: written by the app now (no more drive function). A file is an
-- object at `<issue id>/<random>/<name>` in the bucket, then a row naming it.
-- attachments_guard stamps the uploader, takes size and type from the stored
-- object, and keeps a comment's files to your own comment. Files uploaded to
-- Drive before keep their link (web_view_link) and open in Drive.
-- Storage: whoever reads the issue reads its files; whoever edits it adds
-- them; an object is removed only once no row names it.
--
-- Drops projects.drive_folder_id and the Drive file ids, which only the
-- drive function wrote and nothing reads by name.

insert into storage.buckets (id, name, public, file_size_limit)
values ('attachments', 'attachments', false, 26214400)
on conflict (id) do nothing;

alter table public.projects drop column drive_folder_id;
alter table public.documents drop column drive_file_id;

alter table public.attachments drop column drive_file_id;
alter table public.attachments alter column web_view_link drop not null;
alter table public.attachments add column storage_path text unique;
alter table public.attachments add constraint attachments_where_check
  check (storage_path is not null or web_view_link is not null);

create or replace function public.documents_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null then
    new.created_by := public.current_profile_id();
  end if;
  if new.issue_id is not null
     and not exists (select 1 from public.issues where id = new.issue_id and project_id = new.project_id) then
    raise exception 'That issue is not in this project.' using errcode = '23514';
  end if;
  new.title := trim(new.title);
  return new;
end;
$$;

-- The issue a stored object belongs to: its path's first folder (null if
-- that isn't an id).
create function public.attachment_object_issue(p_name text)
returns uuid language plpgsql immutable set search_path = '' as $$
begin
  return split_part(p_name, '/', 1)::uuid;
exception when invalid_text_representation then
  return null;
end;
$$;

-- An object may be removed once no attachment names it (its row was deleted
-- first, by its uploader or a manager), by whoever edits its issue, or by
-- anyone once the issue itself is gone.
create function public.attachment_object_removable(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.attachments where storage_path = p_name)
     and (public.can_edit_issue(public.attachment_object_issue(p_name))
          or not exists (select 1 from public.issues where id = public.attachment_object_issue(p_name)));
$$;

create function public.attachments_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_meta jsonb;
begin
  if auth.uid() is not null then
    new.uploaded_by := public.current_profile_id();
    new.web_view_link := null;
    if new.storage_path is null or public.attachment_object_issue(new.storage_path) is distinct from new.issue_id then
      raise exception 'A file must be stored under its issue.' using errcode = '23514';
    end if;
    if new.comment_id is not null and not exists (
      select 1 from public.comments where id = new.comment_id and author_id = new.uploaded_by
    ) then
      raise exception 'You can only add files to your own comments.' using errcode = '42501';
    end if;
  end if;
  if new.storage_path is not null then
    select metadata into v_meta from storage.objects where bucket_id = 'attachments' and name = new.storage_path;
    if not found then
      raise exception 'That file was not uploaded.' using errcode = '23514';
    end if;
    new.size_bytes := coalesce((v_meta ->> 'size')::bigint, new.size_bytes);
    new.mime_type := coalesce(nullif(v_meta ->> 'mimetype', ''), new.mime_type);
  end if;
  new.file_name := left(trim(new.file_name), 255);
  return new;
end;
$$;

create trigger attachments_guard
  before insert on public.attachments
  for each row execute function public.attachments_guard();

revoke execute on function public.attachment_object_issue(text), public.attachment_object_removable(text),
  public.attachments_guard() from public, anon, authenticated;
grant execute on function public.attachment_object_issue(text), public.attachment_object_removable(text)
  to authenticated;

grant insert (issue_id, file_name, mime_type, size_bytes, storage_path, comment_id) on public.attachments to authenticated;
grant delete on public.attachments to authenticated;

create policy attachments_insert on public.attachments for insert to authenticated
  with check (public.can_edit_issue(issue_id));
create policy attachments_delete on public.attachments for delete to authenticated
  using (uploaded_by = (select public.current_profile_id())
         or public.can_manage_project((select i.project_id from public.issues i where i.id = issue_id)));

create policy attachments_objects_select on storage.objects for select to authenticated
  using (bucket_id = 'attachments' and public.can_view_issue(public.attachment_object_issue(name)));
create policy attachments_objects_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and public.can_edit_issue(public.attachment_object_issue(name)));
create policy attachments_objects_delete on storage.objects for delete to authenticated
  using (bucket_id = 'attachments' and public.attachment_object_removable(name));
