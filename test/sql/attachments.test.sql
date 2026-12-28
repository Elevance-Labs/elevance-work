-- An issue's files: objects in the `attachments` storage bucket under
-- `<issue id>/…`, then a row naming the object. attachments_guard stamps the
-- uploader, takes size and type from the object and keeps a comment's files
-- to your own comment; deleting the comment leaves the file on the issue.

select t.login('sara');
select t.eq('an issue', t.new_issue('WEB', 'Hero banner'), 'WEB-1');
select t.eq('…and another', t.new_issue('WEB', 'Footer'), 'WEB-2');
insert into public.comments (issue_id, body) values (t.issue('WEB-1'), '<p>Screenshot attached</p>');

-- ---------------- storing the file ----------------
select t.eq('someone who edits the issue stores a file under it',
  t.rows($$insert into storage.objects (bucket_id, name, owner, metadata)
           values ('attachments', t.issue('WEB-1') || '/a/shot.png', auth.uid(), '{"size": 1234, "mimetype": "image/png"}')$$), 1::bigint);
select t.eq('…and another, for nothing yet',
  t.rows($$insert into storage.objects (bucket_id, name, owner, metadata)
           values ('attachments', t.issue('WEB-1') || '/b/notes.txt', auth.uid(), '{"size": 5, "mimetype": "text/plain"}')$$), 1::bigint);
select t.throws('…but not under a path that is no issue',
  $$insert into storage.objects (bucket_id, name, owner) values ('attachments', 'loose/file.png', auth.uid())$$, '42501');

select t.login('omar');
select t.throws('a viewer stores no file', $$insert into storage.objects (bucket_id, name, owner)
  values ('attachments', t.issue('WEB-1') || '/c/x.png', auth.uid())$$, '42501');
select t.eq('…but reads the issue''s files', (select count(*) from storage.objects where bucket_id = 'attachments'), 2::bigint);

select t.login('hina');
select t.eq('someone outside a private project reads none of its files',
  (select count(*) from storage.objects where bucket_id = 'attachments'), 0::bigint);

-- ---------------- the row ----------------
select t.login('sara');
select t.eq('the file is recorded with its comment',
  t.rows($$insert into public.attachments (issue_id, file_name, mime_type, size_bytes, storage_path, comment_id)
           select t.issue('WEB-1'), 'shot.png', 'x/x', 1, t.issue('WEB-1') || '/a/shot.png', c.id
             from public.comments c where c.issue_id = t.issue('WEB-1')$$), 1::bigint);
select t.eq('…by its uploader, with the stored size and type',
  (select (uploaded_by, size_bytes, mime_type)::text from public.attachments),
  (t.pid('sara'), 1234, 'image/png')::text);
select t.throws('a row needs a stored file',
  $$insert into public.attachments (issue_id, file_name, mime_type, size_bytes, storage_path)
    values (t.issue('WEB-1'), 'ghost.png', 'image/png', 1, t.issue('WEB-1') || '/z/ghost.png')$$, '23514');
select t.throws('…stored under its own issue',
  $$insert into public.attachments (issue_id, file_name, mime_type, size_bytes, storage_path)
    values (t.issue('WEB-2'), 'notes.txt', 'text/plain', 1, t.issue('WEB-1') || '/b/notes.txt')$$, '23514');
select t.throws('…and not a Drive link',
  $$insert into public.attachments (issue_id, file_name, mime_type, size_bytes, web_view_link)
    values (t.issue('WEB-1'), 'a.png', 'image/png', 1, 'https://drive.google.com/x')$$, '42501');
select t.eq('a stored object goes only once no row names it',
  t.rows($$delete from storage.objects where name = t.issue('WEB-1') || '/a/shot.png'$$), 0::bigint);

select t.login('amna');
insert into public.comments (issue_id, body) values (t.issue('WEB-1'), '<p>Mine</p>');
select t.login('sara');
select t.throws('files go only with your own comments',
  $$insert into public.attachments (issue_id, file_name, mime_type, size_bytes, storage_path, comment_id)
    select t.issue('WEB-1'), 'notes.txt', 'text/plain', 5, t.issue('WEB-1') || '/b/notes.txt', c.id
      from public.comments c where c.body = '<p>Mine</p>'$$, '42501');

-- Adding a file is an edit: after 15 minutes, only an admin's.
select t.superuser();
update public.comments set created_at = now() - interval '15 minutes' where body = '<p>Screenshot attached</p>';
select t.login('sara');
select t.throws('a member adds no file to their comment after 15 minutes',
  $$insert into public.attachments (issue_id, file_name, mime_type, size_bytes, storage_path, comment_id)
    select t.issue('WEB-1'), 'notes.txt', 'text/plain', 5, t.issue('WEB-1') || '/b/notes.txt', c.id
      from public.comments c where c.body = '<p>Screenshot attached</p>'$$, '42501', 'after 15 minutes');
-- Open again, for the checks below (as an admin: the guard holds for whoever is signed in).
select t.login('amna');
select t.superuser();
update public.comments set created_at = now() where body = '<p>Screenshot attached</p>';

-- ---------------- reading ----------------
select t.login('omar');
select t.eq('a viewer of the project reads which comment a file came with',
  (select count(*) from public.attachments where comment_id is not null), 1::bigint);
select t.eq('…but removes no one''s file', t.rows($$delete from public.attachments$$), 0::bigint);

select t.login('hina');
select t.eq('someone outside a private project sees none of them', (select count(*) from public.attachments), 0::bigint);

select t.login('sara');
select t.throws('nobody signed in moves a file to another comment',
  $$update public.attachments set comment_id = null$$, '42501');

-- ---------------- deleting the comment ----------------
delete from public.comments where issue_id = t.issue('WEB-1') and author_id = t.pid('sara');
select t.superuser();
select t.eq('deleting the comment keeps its file on the issue',
  (select count(*) from public.attachments where issue_id = t.issue('WEB-1')), 1::bigint);
select t.eq('…no longer with the comment',
  (select comment_id is null from public.attachments where file_name = 'shot.png'), true);

-- ---------------- removing ----------------
select t.login('sara');
select t.eq('a file stored but never recorded is removed',
  t.rows($$delete from storage.objects where name = t.issue('WEB-1') || '/b/notes.txt'$$), 1::bigint);
select t.eq('the uploader removes the row',
  t.rows($$delete from public.attachments where file_name = 'shot.png'$$), 1::bigint);
select t.eq('…then its file',
  t.rows($$delete from storage.objects where name = t.issue('WEB-1') || '/a/shot.png'$$), 1::bigint);
