-- A project's labels: made by saving an issue, kept once no issue has them,
-- and deleted by an admin only when unused.

select t.login('sara');
select t.new_issue('WEB', 'Hero banner'); -- WEB-1
select t.new_issue('WEB', 'Footer');      -- WEB-2
update public.issues set labels = array['Front End', 'seo'] where key = 'WEB-1';
update public.issues set labels = array['seo', 'copy'] where key = 'WEB-2';
select t.eq('a label used on an issue is the project''s',
  (select string_agg(name, ' ' order by name) from public.project_labels), 'copy front-end seo');
update public.issues set labels = '{}' where key = 'WEB-2';
select t.eq('…and stays when no issue has it any more',
  (select string_agg(name, ' ' order by name) from public.project_labels), 'copy front-end seo');
select t.throws('nobody adds one but by an issue',
  $$insert into public.project_labels (project_id, name) values (t.project('WEB'), 'x')$$, '42501');
select t.eq('which are unused is for its admins', (select count(*) from public.unused_labels(t.project('WEB'))), 0::bigint);
select t.eq('a member deletes none', t.rows($$delete from public.project_labels where name = 'copy'$$), 0::bigint);

select t.login('omar');
select t.eq('a viewer reads them', (select count(*) from public.project_labels), 3::bigint);
select t.login('hina');
select t.eq('someone outside a private project sees none',
  (select count(*) from public.project_labels), 0::bigint);
select t.as_anon();
select t.throws('anon can''t ask', $$select * from public.unused_labels('00000000-0000-0000-0000-000000000000')$$, '42501');

select t.login('amna');
select t.eq('an admin sees the unused ones', (select string_agg(x, ' ') from public.unused_labels(t.project('WEB')) x), 'copy');
select t.throws('an admin can''t delete one in use', $$delete from public.project_labels where name = 'seo'$$, '23514', 'The label seo is on an issue');
select t.eq('…but deletes an unused one', t.rows($$delete from public.project_labels where name = 'copy'$$), 1::bigint);
select t.eq('a project goes with its labels, used or not', t.rows($$delete from public.projects where key = 'WEB'$$), 1::bigint);
select t.superuser();
select t.eq('…all of them', (select count(*) from public.project_labels), 0::bigint);
