-- Who sees a saved filter (private, named people, the filtered projects'
-- people), and the epic an issue is under (epic_id).

-- ---------------- private ----------------
select t.login('sara');
insert into public.saved_filters (name, query) values ('Mine', '{"assignees": ["me"]}');
select t.eq('a filter is private unless it says', (select visibility::text from public.saved_filters where name = 'Mine'), 'private');
select t.login('amna');
select t.eq('…from admins too', (select count(*) from public.saved_filters), 0::bigint);

-- ---------------- people ----------------
select t.login('sara');
insert into public.saved_filters (name, query, visibility, shared_with)
values ('For Hina', '{}', 'people', array[t.pid('hina'), t.pid('hina'), t.pid('sara'), t.pid('zara')]);
select t.eq('it keeps active people, each once, never its owner',
  (select shared_with from public.saved_filters where name = 'For Hina'), array[t.pid('hina')]);
select t.login('hina');
select t.eq('someone named sees it, whatever their projects', (select string_agg(name, ',') from public.saved_filters), 'For Hina');
select t.eq('…but can''t change it', t.rows($$update public.saved_filters set name = 'x'$$), 0::bigint);
select t.eq('…nor delete it', t.rows($$delete from public.saved_filters$$), 0::bigint);
insert into public.saved_filter_pins (filter_id) select id from public.saved_filters where name = 'For Hina';
select t.eq('…and may pin it for themselves', (select count(*) from public.saved_filter_pins), 1::bigint);
select t.login('omar');
select t.eq('someone not named doesn''t', (select count(*) from public.saved_filters), 0::bigint);
select t.login('sara');
select t.eq('a pin is only the pinner''s', (select count(*) from public.saved_filter_pins), 0::bigint);
insert into public.saved_filters (name, query, visibility, shared_with) values ('Nobody', '{}', 'people', '{}');
select t.eq('shared with nobody is private', (select visibility::text from public.saved_filters where name = 'Nobody'), 'private');

-- ---------------- projects ----------------
select t.throws('sharing with projects needs a project in the filter',
  $$insert into public.saved_filters (name, query, visibility) values ('None', '{}', 'projects')$$, '23514', 'Filter by a project first');
select t.throws('…a real one', $$insert into public.saved_filters (name, query, visibility)
  values ('Odd', '{"projects": ["nope", 3]}', 'projects')$$, '23514');
insert into public.saved_filters (name, query, visibility)
values ('Website bugs', jsonb_build_object('projects', jsonb_build_array(t.project('WEB'))), 'projects');
select t.throws('the projects are read from the filter, not the client',
  $$update public.saved_filters set project_ids = '{}'$$, '42501');
select t.login('omar');
select t.eq('whoever is on the project sees it, viewers too', (select string_agg(name, ',') from public.saved_filters), 'Website bugs');
select t.login('hina');
select t.eq('someone who isn''t doesn''t', (select string_agg(name, ',') from public.saved_filters), 'For Hina');

select t.login('sara');
update public.saved_filters set query = jsonb_build_object('projects', jsonb_build_array(t.project('WEB'), t.project('OPS')))
 where name = 'Website bugs';
select t.login('hina');
select t.eq('with several projects, any one of them will do',
  (select count(*) from public.saved_filters where name = 'Website bugs'), 1::bigint);
select t.login('sara');
select t.throws('taking the last project out asks who sees it instead',
  $$update public.saved_filters set query = '{}' where name = 'Website bugs'$$, '23514');
update public.saved_filters set query = '{}', visibility = 'private' where name = 'Website bugs';
select t.eq('a private filter names no projects', (select project_ids from public.saved_filters where name = 'Website bugs'), '{}'::uuid[]);

select t.login('hina');
select t.throws('you can''t share with a project you can''t see', format(
  $$insert into public.saved_filters (name, query, visibility) values ('Sneaky', '{"projects": ["%s"]}', 'projects')$$, t.project('WEB')), '23514');

select t.superuser();
delete from public.project_members where project_id = t.project('WEB') and profile_id = t.pid('omar');
select t.login('sara');
update public.saved_filters set query = jsonb_build_object('projects', jsonb_build_array(t.project('WEB'))), visibility = 'projects'
 where name = 'Website bugs';
select t.login('omar');
select t.eq('leaving the project takes the filter with it', (select count(*) from public.saved_filters), 0::bigint);

-- ---------------- the previous build's "shared" ----------------
select t.login('sara');
insert into public.saved_filters (name, query, shared) values ('Old team', '{}', true);
insert into public.saved_filters (name, query, shared)
values ('Old web', jsonb_build_object('projects', jsonb_build_array(t.project('WEB'))), true);
select t.eq('shared with everyone becomes its projects'' people, or everyone active',
  (select string_agg(name || ':' || visibility, ',' order by name) from public.saved_filters where name like 'Old%'),
  'Old team:people,Old web:projects');
select t.ok('…and shared still says "not private"', (select bool_and(shared = (visibility <> 'private')) from public.saved_filters));
select t.login('hina');
select t.eq('…so everyone sees the one that names no project', (select count(*) from public.saved_filters where name = 'Old team'), 1::bigint);

-- ---------------- the epic an issue is under ----------------
select t.login('amna');
select t.new_issue('WEB', 'Launch', 'Epic');
select t.new_issue('WEB', 'Hero', 'Story', jsonb_build_object('parent_id', t.issue('WEB-1')));
select t.new_issue('WEB', 'Copy', 'Sub-task', jsonb_build_object('parent_id', t.issue('WEB-2')));
select t.new_issue('WEB', 'Loose');
select t.eq('an issue''s epic is its parent; a sub-task''s, its parent''s; an epic has none',
  (select string_agg(i.key, ',' order by i.number) from public.issues i where i.epic_id = t.issue('WEB-1')), 'WEB-2,WEB-3');
select t.eq('…and the rest have none',
  (select string_agg(i.key, ',' order by i.number) from public.issues i where i.epic_id is null), 'WEB-1,WEB-4');

select t.as_anon();
select t.throws('nothing for the anonymous key', $$select count(*) from public.saved_filters$$, '42501');
