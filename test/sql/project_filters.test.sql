-- Filters saved from a project's Worklog, Board and Cycles: who sees,
-- shares, changes and deletes them.

select t.login('sara');
insert into public.project_filters (project_id, name, query) values (t.project('WEB'), '  Bugs ', '{"type": "bug"}');
insert into public.project_filters (project_id, name, query, shared) values (t.project('WEB'), 'Mine', '{"labels": "web"}', false);
select t.eq('a filter is shared unless it says, its name tidied, its creator stamped',
  (select name || ':' || shared || ':' || (created_by = t.pid('sara')) from public.project_filters where name = 'Bugs'), 'Bugs:true:true');
select t.throws('nobody saves one in another''s name',
  format($$insert into public.project_filters (project_id, name, query, created_by) values (%L, 'x', '{}', %L)$$, t.project('WEB'), t.pid('omar')), '42501');
select t.throws('a name is needed',
  format($$insert into public.project_filters (project_id, name, query) values (%L, '  ', '{}')$$, t.project('WEB')), '23514');
select t.throws('it stays in its project',
  format($$update public.project_filters set project_id = %L$$, t.project('OPS')), '42501');

-- ---------------- a viewer ----------------
select t.login('omar');
select t.eq('a viewer sees the shared one, not someone''s private one', (select string_agg(name, ',') from public.project_filters), 'Bugs');
select t.eq('…can''t change it', t.rows($$update public.project_filters set name = 'x'$$), 0::bigint);
select t.eq('…nor delete it', t.rows($$delete from public.project_filters$$), 0::bigint);
select t.throws('…nor share one', format($$insert into public.project_filters (project_id, name, query) values (%L, 'x', '{}')$$, t.project('WEB')), '42501');
insert into public.project_filters (project_id, name, query, shared) values (t.project('WEB'), 'Omar''s', '{}', false);
select t.throws('…but saves one for themselves, which stays theirs', $$update public.project_filters set shared = true where name = 'Omar''s'$$, '42501');

-- ---------------- outside the project ----------------
select t.login('hina');
select t.eq('someone outside the project sees none', (select count(*) from public.project_filters), 0::bigint);
select t.throws('…and saves none there',
  format($$insert into public.project_filters (project_id, name, query, shared) values (%L, 'x', '{}', false)$$, t.project('WEB')), '42501');

-- ---------------- managers and the creator ----------------
select t.login('amna');
select t.eq('private ones are hidden from admins too', (select string_agg(name, ',') from public.project_filters), 'Bugs');
select t.eq('an admin or manager tidies a shared one', t.rows($$update public.project_filters set name = 'Open bugs'$$), 1::bigint);
select t.throws('…but can''t make it private to its creator', $$update public.project_filters set shared = false$$, '42501');
select t.login('sara');
select t.eq('its creator renames, edits and unshares it',
  t.rows($$update public.project_filters set name = 'My bugs', query = '{"type": "bug", "labels": "web"}', shared = false where name = 'Open bugs'$$), 1::bigint);
select t.login('omar');
select t.eq('…and then only they see it', (select string_agg(name, ',') from public.project_filters), 'Omar''s');
select t.login('sara');
select t.eq('its creator deletes it', t.rows($$delete from public.project_filters where name = 'My bugs'$$), 1::bigint);

-- ---------------- leaving, and the anonymous key ----------------
select t.superuser();
delete from public.project_members where project_id = t.project('WEB') and profile_id = t.pid('sara');
select t.login('sara');
select t.eq('leaving the project takes your filters with it', (select count(*) from public.project_filters), 0::bigint);
select t.as_anon();
select t.throws('nothing for the anonymous key', $$select count(*) from public.project_filters$$, '42501');
