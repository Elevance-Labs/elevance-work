-- Import mode (scripts/jira-import): with nobody signed in and app.importing
-- on, rows keep their own numbers, dates and people, the triggers write no
-- history or watchers of their own, and nothing is sent. A signed-in person
-- can't turn it on, and every other rule still holds.

-- Chat is set up, so anything announced would be recorded in net.calls.
insert into vault.decrypted_secrets values
  ('functions_url', 'https://ref.supabase.co/functions/v1/'), ('functions_secret', 's3cret');
insert into public.project_integrations (project_id, chat_webhook_url)
values (t.project('WEB'), 'https://chat.googleapis.com/v1/spaces/X/messages?key=k');
insert into public.workspace_settings (chat_webhook_url)
select 'https://chat.googleapis.com/v1/spaces/W/messages?key=k'
 where not exists (select 1 from public.workspace_settings);
update public.workspace_settings set chat_webhook_url = 'https://chat.googleapis.com/v1/spaces/W/messages?key=k';

-- ---------------- a signed-in person can't turn it on ----------------
select t.login('sara');
select set_config('app.importing', 'on', false);
select t.throws('a signed-in person can''t send a number at all (column grants)',
  $$insert into public.issues (project_id, type_id, title, number) values (t.project('WEB'), t.type('Task'), 'Mine', 500)$$, '42501');
select t.throws('…nor a creation date',
  $$insert into public.issues (project_id, type_id, title, created_at) values (t.project('WEB'), t.type('Task'), 'Mine', now() - interval '1 year')$$, '42501');
insert into public.issues (project_id, type_id, title, assignee_id, description)
values (t.project('WEB'), t.type('Task'), 'Signed in', t.pid('sara'),
        '<p><span data-type="mention" data-id="' || t.pid('omar') || '">@Omar</span></p>');
select t.superuser();
select t.eq('the mention is still notified', (select count(*) from t.notifications('omar')), 1::bigint);
select t.eq('a signed-in person gets the next number, not their own',
  (select key from public.issues where title = 'Signed in'), 'WEB-1');
select t.ok('…and today''s date', (select created_at > now() - interval '1 minute' from public.issues where title = 'Signed in'));
select t.eq('…and the usual history', (select count(*) from public.issue_events where issue_id = t.issue('WEB-1') and field = 'created'), 1::bigint);
select t.ok('…and the usual announcement', (select count(*) > 0 from net.calls));
truncate net.calls;
delete from public.notifications;
select set_config('app.importing', '', false);

-- ---------------- importing ----------------
select set_config('test.uid', '', false);   -- nobody signed in: a direct connection
select set_config('app.importing', 'on', false);
select t.ok('import mode is on', public.importing());

insert into public.releases (project_id, name, release_date, status, released_at, created_by, created_at)
values (t.project('WEB'), 'June', '2025-06-30', 'released', '2025-06-30 12:00+05', t.pid('omar'), '2025-06-01 09:00+05');
select t.eq('a release keeps who made it',
  (select created_by from public.releases where name = 'June'), t.pid('omar'));
select t.eq('…and when it was released',
  (select released_at from public.releases where name = 'June'), '2025-06-30 12:00+05'::timestamptz);

insert into public.cycles (project_id, number, name, state, start_date, end_date, started_at, completed_at)
values (t.project('WEB'), 7, 'Cycle 7', 'past', '2025-06-02', '2025-06-15', '2025-06-02', '2025-06-15');

insert into public.issues (project_id, type_id, title, number, status_id, created_at, updated_at, resolved_at,
                           created_by, reporter_id, assignee_id, place, cycle_id, release_id, description)
values (t.project('WEB'), t.type('Story'), 'From Jira', 40, t.status('WEB', 'Done'),
        '2025-06-03 10:00+05', '2025-06-20 10:00+05', '2025-06-14 18:00+05',
        t.pid('sara'), t.pid('sara'), t.pid('zara'), 'cycle', t.cycle('WEB', '7'),
        (select id from public.releases where name = 'June'),
        '<p>Hi <span data-type="mention" data-id="' || t.pid('sara') || '" data-label="Sara">@Sara</span></p>');
select t.eq('an imported issue keeps its number', (select number from public.issues where title = 'From Jira'), 40);
select t.eq('…and its key follows', (select key from public.issues where title = 'From Jira'), 'WEB-40');
select t.eq('…and the counter moves past it', (select issue_counter from public.projects where key = 'WEB'), 40);
select t.eq('…its creation date', (select created_at from public.issues where key = 'WEB-40'), '2025-06-03 10:00+05'::timestamptz);
select t.eq('…last update', (select updated_at from public.issues where key = 'WEB-40'), '2025-06-20 10:00+05'::timestamptz);
select t.eq('…when it was resolved', (select resolved_at from public.issues where key = 'WEB-40'), '2025-06-14 18:00+05'::timestamptz);
select t.eq('…and who made it', (select created_by from public.issues where key = 'WEB-40'), t.pid('sara'));
select t.eq('it may sit in the past cycle it was finished in',
  (select cycle_id from public.issues where key = 'WEB-40'), t.cycle('WEB', '7'));
select t.eq('it keeps an assignee who has since left', (select assignee_id from public.issues where key = 'WEB-40'), t.pid('zara'));
insert into public.issues (project_id, type_id, title, number, status_id, resolved_at, place) values
  (t.project('WEB'), t.type('Task'), 'Never planned', 38, t.status('WEB', 'Done'), '2025-06-14 18:00+05', 'worklog'),
  (t.project('WEB'), t.type('Epic'), 'Under way', 39, t.status('WEB', 'In Progress'), null, 'worklog');
select t.eq('what was closed without being planned stays closed in the Worklog; open work there has no status',
  (select string_agg(number || ':' || (status_id = t.status('WEB', 'Done')) || ':' || (resolved_at is not null), ' ' order by number)
     from public.issues where number in (38, 39) and project_id = t.project('WEB')), '38:true:true 39:false:false');
delete from public.issues where number in (38, 39) and project_id = t.project('WEB');
select t.eq('no history is written for it (the import brings its own)',
  (select count(*) from public.issue_events where issue_id = t.issue('WEB-40')), 0::bigint);
select t.eq('no watchers are added', (select count(*) from public.issue_watchers where issue_id = t.issue('WEB-40')), 0::bigint);

insert into public.issues (project_id, type_id, title, number, created_at)
values (t.project('WEB'), t.type('Task'), 'Older', 12, '2025-01-01');
select t.eq('a lower number is kept too', (select key from public.issues where title = 'Older'), 'WEB-12');
select t.eq('…and doesn''t lower the counter', (select issue_counter from public.projects where key = 'WEB'), 40);
insert into public.issues (project_id, type_id, title) values (t.project('WEB'), t.type('Task'), 'No number');
select t.eq('without a number the counter gives the next', (select key from public.issues where title = 'No number'), 'WEB-41');
select t.throws('two issues can''t share a number',
  $$insert into public.issues (project_id, type_id, title, number) values (t.project('WEB'), t.type('Task'), 'Again', 40)$$, '23505');

insert into public.comments (issue_id, author_id, body, created_at, edited_at)
values (t.issue('WEB-40'), t.pid('omar'), '<p>Looks good, <span data-type="mention" data-id="' || t.pid('sara') || '">@Sara</span></p>',
        '2025-06-10 11:00+05', '2025-06-10 12:00+05');
select t.eq('a comment keeps its author', (select author_id from public.comments where issue_id = t.issue('WEB-40')), t.pid('omar'));
select t.eq('…and its dates', (select created_at from public.comments where issue_id = t.issue('WEB-40')), '2025-06-10 11:00+05'::timestamptz);
select t.eq('…its author isn''t made a watcher', (select count(*) from public.issue_watchers where issue_id = t.issue('WEB-40')), 0::bigint);

insert into public.issue_links (source_id, target_id, kind, created_by, created_at)
values (t.issue('WEB-12'), t.issue('WEB-40'), 'blocks', t.pid('omar'), '2025-06-05');
select t.eq('a link keeps who made it', (select created_by from public.issue_links where source_id = t.issue('WEB-12')), t.pid('omar'));

select t.eq('nobody is notified of any of it', (select count(*) from public.notifications), 0::bigint);
select t.eq('nothing is announced or sent (Chat, pushes, calendar)', (select count(*) from net.calls), 0::bigint);

-- ---------------- every other rule still holds ----------------
select t.throws('a sub-task still needs a parent',
  $$insert into public.issues (project_id, type_id, title, number) values (t.project('WEB'), t.type('Sub-task'), 'Orphan', 60)$$,
  '23514', 'needs a parent');
select t.throws('an epic still stays in the worklog',
  $$insert into public.issues (project_id, type_id, title, number, place) values (t.project('WEB'), t.type('Epic'), 'Big', 61, 'board')$$,
  '23514', 'epic stays');
select t.throws('a status must still be the project''s',
  $$insert into public.issues (project_id, type_id, title, number, status_id) values (t.project('WEB'), t.type('Task'), 'Odd', 62, t.status('OPS', 'Done'))$$,
  '23514', 'not part of this project');

-- ---------------- and off again ----------------
select set_config('app.importing', '', false);
select t.ok('import mode is off once the setting is cleared', not public.importing());
insert into public.issues (project_id, type_id, title, number, created_at) values (t.project('WEB'), t.type('Task'), 'After', 900, '2020-01-01');
select t.eq('outside an import the counter numbers again', (select key from public.issues where title = 'After'), 'WEB-42');
select t.ok('…and stamps today', (select created_at > now() - interval '1 minute' from public.issues where title = 'After'));
select t.eq('…and history is written again', (select count(*) from public.issue_events where issue_id = t.issue('WEB-42') and field = 'created'), 1::bigint);

-- No client can call the helper.
select t.login('amna');
select t.throws('the helper isn''t callable by clients', $$select public.importing()$$, '42501');
