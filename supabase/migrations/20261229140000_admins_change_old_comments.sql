-- 15 minutes after a comment was posted, a project's admins (workspace admins
-- included) can still edit or delete it, or add a file to their own; nobody
-- else can. Admins may now edit anyone's comment, at any time: it stays its
-- author's, marked edited.
--
-- comment_locked takes the comment's issue, to know who is asking. The
-- previous build keeps working: it offers an admin fewer buttons.

-- A comment is its author's to edit, and theirs or a manager's to delete, for
-- 15 minutes; after that only a project's admins change it (COMMENT_EDIT_MS
-- in src/lib/permissions.ts mirrors the limit). Whether it's locked for you.
create or replace function public.comment_locked(p_created_at timestamptz, p_issue uuid)
returns boolean language sql stable set search_path = '' as $$
  select auth.uid() is not null and p_created_at <= now() - interval '15 minutes'
     and not public.can_admin_project((select project_id from public.issues where id = p_issue));
$$;

create or replace function public.comments_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_parent public.comments;
begin
  if tg_op = 'DELETE' then
    -- Its issue going (already gone here) takes its comments, however old.
    if public.comment_locked(old.created_at, old.issue_id) and exists (select 1 from public.issues where id = old.issue_id) then
      raise exception 'Only an admin can delete a comment after 15 minutes.' using errcode = '42501';
    end if;
    return old;
  end if;
  -- Replies are one level deep: to a comment on the same issue, never to a reply.
  if tg_op = 'INSERT' and new.parent_id is not null then
    select * into v_parent from public.comments where id = new.parent_id and issue_id = new.issue_id;
    if not found then
      raise exception 'The comment you are replying to is no longer there.' using errcode = '23514';
    elsif v_parent.parent_id is not null then
      raise exception 'A reply can''t be replied to: reply to the comment it is under.' using errcode = '23514';
    end if;
  end if;
  if tg_op = 'INSERT' and public.importing() then
    -- An import keeps the comment's own author and dates.
    return new;
  elsif tg_op = 'INSERT' then
    new.author_id := public.current_profile_id();
    new.created_at := now();
    new.edited_at := null;
  else
    if new.parent_id is distinct from old.parent_id then
      if new.parent_id is null and not exists (select 1 from public.comments where id = old.parent_id) then
        -- Its comment was deleted: a comment of its own now, not an edit.
        return new;
      end if;
      raise exception 'A reply stays under its comment.' using errcode = '42501';
    end if;
    if new.issue_id <> old.issue_id or new.author_id is distinct from old.author_id then
      raise exception 'A comment stays on its issue and with its author.' using errcode = '42501';
    end if;
    if public.comment_locked(old.created_at, old.issue_id) then
      raise exception 'Only an admin can edit a comment after 15 minutes.' using errcode = '42501';
    end if;
    new.edited_at := now();
  end if;
  return new;
end;
$$;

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
    if exists (select 1 from public.comments where id = new.comment_id and public.comment_locked(created_at, issue_id)) then
      raise exception 'Only an admin can add files to a comment after 15 minutes.' using errcode = '42501';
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

-- An admin edits anyone's comment (it stays its author's, marked edited); the time limit is comments_guard's.
drop policy if exists comments_update on public.comments;
create policy comments_update on public.comments for update to authenticated
  using (author_id = (select public.current_profile_id())
         or public.can_admin_project((select i.project_id from public.issues i where i.id = issue_id)))
  with check (author_id = (select public.current_profile_id())
              or public.can_admin_project((select i.project_id from public.issues i where i.id = issue_id)));

drop function if exists public.comment_locked(timestamptz);
revoke execute on function public.comment_locked(timestamptz, uuid) from public, anon, authenticated;
