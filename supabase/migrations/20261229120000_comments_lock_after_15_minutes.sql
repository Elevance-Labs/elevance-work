-- A comment can't be edited or deleted 15 minutes after it was posted.
--
-- Until then nothing changes: its author edits it, its author or a project
-- admin or manager deletes it. After that comments_guard refuses both,
-- whoever asks, and attachments_guard refuses adding a file to it. Deleting
-- the issue still takes its comments, and work with nobody signed in (the
-- service role, an import) isn't held to it. The previous build keeps
-- working: it still offers Edit and Delete, and shows the refusal.

-- A comment is its author's to edit, and theirs or a manager's to delete, for
-- 15 minutes; after that nobody signed in changes it (COMMENT_EDIT_MS in
-- src/lib/permissions.ts mirrors the limit).
create function public.comment_locked(p_created_at timestamptz)
returns boolean language sql stable set search_path = '' as $$
  select auth.uid() is not null and p_created_at <= now() - interval '15 minutes';
$$;

create or replace function public.comments_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    -- Its issue going (already gone here) takes its comments, however old.
    if public.comment_locked(old.created_at) and exists (select 1 from public.issues where id = old.issue_id) then
      raise exception 'A comment can''t be deleted after 15 minutes.' using errcode = '42501';
    end if;
    return old;
  end if;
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
    if public.comment_locked(old.created_at) then
      raise exception 'A comment can''t be edited after 15 minutes.' using errcode = '42501';
    end if;
    new.edited_at := now();
  end if;
  return new;
end;
$$;

drop trigger comments_guard on public.comments;
create trigger comments_guard
  before insert or update or delete on public.comments
  for each row execute function public.comments_guard();

create or replace function public.attachments_guard()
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
    -- Adding a file is an edit.
    if exists (select 1 from public.comments where id = new.comment_id and public.comment_locked(created_at)) then
      raise exception 'Files can''t be added to a comment after 15 minutes.' using errcode = '42501';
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

revoke execute on function public.comment_locked(timestamptz) from public, anon, authenticated;
