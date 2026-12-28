-- Replies to comments, one level deep.
--
-- comments.parent_id names the comment a reply is under: on the same issue,
-- and not a reply itself (comments_guard). It is set when the reply is
-- posted and never changed; deleting the comment leaves its replies on the
-- issue as comments of their own, unedited. A reply is a comment in every
-- other way (watchers, mentions, Chat, files, reactions, the 15 minutes).
-- The previous build keeps working: it lists replies among the comments.

alter table public.comments
  add column parent_id uuid,
  add constraint comments_parent_fkey foreign key (parent_id, issue_id)
    references public.comments (id, issue_id) on delete set null (parent_id);
create index comments_parent_idx on public.comments (parent_id) where parent_id is not null;

grant insert (parent_id) on public.comments to authenticated;

create or replace function public.comments_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_parent public.comments;
begin
  if tg_op = 'DELETE' then
    -- Its issue going (already gone here) takes its comments, however old.
    if public.comment_locked(old.created_at) and exists (select 1 from public.issues where id = old.issue_id) then
      raise exception 'A comment can''t be deleted after 15 minutes.' using errcode = '42501';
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
    if public.comment_locked(old.created_at) then
      raise exception 'A comment can''t be edited after 15 minutes.' using errcode = '42501';
    end if;
    new.edited_at := now();
  end if;
  return new;
end;
$$;
