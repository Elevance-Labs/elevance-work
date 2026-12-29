-- Web links on an issue: whoever edits the issue adds and changes them, who
-- added one (or a manager) removes it, and only web addresses and small data:
-- images are kept.

select t.login('sara');
select t.eq('an issue', t.new_issue('WEB', 'Hero banner'), 'WEB-1');
select t.eq('a member adds a link, with a title and an icon',
  t.rows($$insert into public.issue_web_links (issue_id, url, title, icon)
           values (t.issue('WEB-1'), 'https://example.com/brief?a=1#top', '  The brief ', 'data:image/png;base64,iVBORw0KGgo=')$$), 1::bigint);
select t.eq('…in their name, its title trimmed',
  (select (created_by, title)::text from public.issue_web_links), (t.pid('sara'), 'The brief')::text);
select t.eq('a title and an icon are optional, and a blank title is none',
  t.rows($$insert into public.issue_web_links (issue_id, url, title) values (t.issue('WEB-1'), 'http://example.com', ' ')$$), 1::bigint);
select t.eq('…so neither is kept', (select count(*) from public.issue_web_links where title is null and icon is null), 1::bigint);

-- ---------------- what is kept ----------------
select t.throws('only web addresses',
  $$insert into public.issue_web_links (issue_id, url) values (t.issue('WEB-1'), 'javascript:alert(1)')$$, '23514');
select t.throws('…whole ones',
  $$insert into public.issue_web_links (issue_id, url) values (t.issue('WEB-1'), 'https://a.example/x y')$$, '23514');
select t.throws('an icon is an image, not an address',
  $$insert into public.issue_web_links (issue_id, url, icon) values (t.issue('WEB-1'), 'https://a.example', 'https://a.example/favicon.ico')$$, '23514');
select t.throws('…nor any other data',
  $$insert into public.issue_web_links (issue_id, url, icon) values (t.issue('WEB-1'), 'https://a.example', 'data:text/html;base64,AAAA')$$, '23514');
select t.throws('…and a small one',
  $$insert into public.issue_web_links (issue_id, url, icon)
    values (t.issue('WEB-1'), 'https://a.example', 'data:image/png;base64,' || repeat('A', 90000))$$, '23514');
select t.throws('nobody says who added it',
  $$insert into public.issue_web_links (issue_id, url, created_by) values (t.issue('WEB-1'), 'https://a.example', t.pid('omar'))$$, '42501');

-- ---------------- reading and changing ----------------
select t.eq('a member changes a link',
  t.rows($$update public.issue_web_links set title = 'Brief', url = 'https://example.com/brief' where title = 'The brief'$$), 1::bigint);
select t.throws('…but not which issue it is on',
  $$update public.issue_web_links set issue_id = t.issue('WEB-1')$$, '42501');

select t.login('omar');
select t.eq('a viewer reads them', (select count(*) from public.issue_web_links), 2::bigint);
select t.throws('…but adds none',
  $$insert into public.issue_web_links (issue_id, url) values (t.issue('WEB-1'), 'https://a.example')$$, '42501');
select t.eq('…changes none', t.rows($$update public.issue_web_links set title = 'x'$$), 0::bigint);
select t.eq('…and removes none', t.rows($$delete from public.issue_web_links$$), 0::bigint);

select t.login('hina');
select t.eq('someone outside a private project sees none', (select count(*) from public.issue_web_links), 0::bigint);
select t.as_anon();
select t.throws('anon can''t read them', 'select * from public.issue_web_links', '42501');

-- ---------------- removing ----------------
select t.login('amna');
insert into public.issue_web_links (issue_id, url, title) values (t.issue('WEB-1'), 'https://amna.example', 'Amna''s');
select t.login('sara');
select t.eq('a member doesn''t remove someone else''s',
  t.rows($$delete from public.issue_web_links where title = 'Amna''s'$$), 0::bigint);
select t.eq('…but removes their own', t.rows($$delete from public.issue_web_links where title = 'Brief'$$), 1::bigint);
select t.login('amna');
select t.eq('an admin removes anyone''s', t.rows($$delete from public.issue_web_links where title is null$$), 1::bigint);
delete from public.issues where key = 'WEB-1';
select t.superuser();
select t.eq('links go with their issue', (select count(*) from public.issue_web_links), 0::bigint);
