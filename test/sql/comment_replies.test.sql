-- Replies to comments: one level deep, on the comment's own issue, by whoever
-- may comment; deleting a comment leaves its replies as comments; deleting the
-- issue takes them all, however old.

create function t.comment(p_body text) returns uuid language sql stable security definer as
  $$ select id from public.comments where body = p_body $$;
grant execute on function t.comment(text) to authenticated;

select t.login('sara');
select t.new_issue('WEB', 'Hero banner');  -- WEB-1
select t.new_issue('WEB', 'Footer');  -- WEB-2
insert into public.comments (issue_id, body) values (t.issue('WEB-1'), 'root'), (t.issue('WEB-2'), 'elsewhere');

select t.login('omar');
select t.eq('a viewer replies to a comment',
  t.rows($$insert into public.comments (issue_id, parent_id, body) values (t.issue('WEB-1'), t.comment('root'), 'reply')$$), 1::bigint);
select t.eq('…as themselves', (select author_id from public.comments where body = 'reply'), t.pid('omar'));
select t.throws('a reply isn''t replied to',
  $$insert into public.comments (issue_id, parent_id, body) values (t.issue('WEB-1'), t.comment('reply'), 'deep')$$, '23514', 'reply to the comment');
select t.throws('…nor a comment on another issue',
  $$insert into public.comments (issue_id, parent_id, body) values (t.issue('WEB-1'), t.comment('elsewhere'), 'x')$$, '23514');
select t.throws('a reply isn''t moved',
  $$update public.comments set parent_id = null where body = 'reply'$$, '42501');
select t.login('hina');
select t.throws('someone outside a private project can''t reply',
  $$insert into public.comments (issue_id, parent_id, body) values (t.issue('WEB-1'), t.comment('root'), 'x')$$, '42501');

-- ---------------- an old comment ----------------
select t.superuser();
update public.comments set created_at = now() - interval '1 day' where body = 'elsewhere';
select t.throws('not even a direct write moves a reply from a comment that is there',
  $$update public.comments set parent_id = null where body = 'reply'$$, '42501');
select t.login('sara');
select t.eq('a comment past its 15 minutes still takes replies',
  t.rows($$insert into public.comments (issue_id, parent_id, body) values (t.issue('WEB-2'), t.comment('elsewhere'), 'late')$$), 1::bigint);

-- ---------------- deleting ----------------
select t.eq('a comment with replies is deleted', t.rows($$delete from public.comments where body = 'root'$$), 1::bigint);
select t.eq('…and its replies stay, as comments, unedited',
  (select parent_id is null and edited_at is null from public.comments where body = 'reply'), true);
select t.login('amna');
select t.eq('deleting an issue takes its comments and replies, however old',
  t.rows($$delete from public.issues where key = 'WEB-2'$$), 1::bigint);
select t.superuser();
select t.eq('…all of them', (select count(*) from public.comments where body in ('elsewhere', 'late')), 0::bigint);
