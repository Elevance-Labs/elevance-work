-- An issue's owner (assignee_id) and its assignees (coassignee_ids).
select t.login('amna');
update public.project_members set role = 'member' where project_id = t.project('WEB') and profile_id = t.pid('omar');
insert into public.project_members (project_id, profile_id, role) values (t.project('WEB'), t.pid('hina'), 'viewer');
select t.superuser();
create function t.on_it(p_key text) returns text language sql security definer as $$
  select coalesce((select split_part(full_name, ' ', 1) from public.profiles where id = i.assignee_id), '-') || ':' ||
         coalesce((select string_agg(split_part(p.full_name, ' ', 1), ',' order by u.n)
                     from unnest(i.coassignee_ids) with ordinality u(x, n) join public.profiles p on p.id = u.x), '-')
    from public.issues i where key = p_key $$;
delete from public.notifications;

-- ---------------- the list ----------------
select t.login('sara');
select t.new_issue('WEB', 'Nobody yet');  -- WEB-1
select t.eq('a new issue has no owner and no assignees', t.on_it('WEB-1'), '-:-');
insert into public.issues (project_id, type_id, title, assignee_id, coassignee_ids)
values (t.project('WEB'), t.type('Task'), 'Shared', t.pid('sara'), array[t.pid('omar'), t.pid('sara'), t.pid('amna'), t.pid('omar'), null]);  -- WEB-2
select t.eq('assignees: each once, in the order added, never the owner', t.on_it('WEB-2'), 'Sara:Omar,Amna');
update public.issues set assignee_id = t.pid('omar') where key = 'WEB-2';
select t.eq('an assignee made the owner stops being an assignee', t.on_it('WEB-2'), 'Omar:Amna');
update public.issues set assignee_id = null where key = 'WEB-2';
select t.eq('without an owner it keeps its assignees', t.on_it('WEB-2'), '-:Amna');
update public.issues set coassignee_ids = null where key = 'WEB-1';
select t.eq('no list is the empty list', (select coassignee_ids from public.issues where key = 'WEB-1'), '{}'::uuid[]);

-- ---------------- who may be assigned ----------------
select t.throws('a viewer can''t be an assignee',
  $$update public.issues set coassignee_ids = array[t.pid('omar'), t.pid('hina')] where key = 'WEB-1'$$, '23514');
select t.throws('…nor someone deactivated',
  $$update public.issues set coassignee_ids = array[t.pid('zara')] where key = 'WEB-1'$$, '23514');
select t.throws('…nor on a new issue',
  $$insert into public.issues (project_id, type_id, title, coassignee_ids) values (t.project('WEB'), t.type('Task'), 'No', array[t.pid('hina')])$$, '23514');
select t.login('hina');
select t.eq('a viewer assigns nobody', t.rows($$update public.issues set coassignee_ids = array[t.pid('omar')] where key = 'WEB-1'$$), 0::bigint);
select t.login('amna');
update public.issues set coassignee_ids = array[t.pid('omar')] where key = 'WEB-1';
delete from public.project_members where project_id = t.project('WEB') and profile_id = t.pid('omar');
update public.issues set coassignee_ids = array[t.pid('omar'), t.pid('sara')] where key = 'WEB-1';
select t.eq('someone who left the project since stays, as an owner does', t.on_it('WEB-1'), '-:Omar,Sara');
insert into public.project_members (project_id, profile_id, role) values (t.project('WEB'), t.pid('omar'), 'member');

-- ---------------- history, watchers, notifications ----------------
select t.superuser();
delete from public.notifications;
select t.login('sara');
select t.new_issue('WEB', 'Told', 'Task', '{}');  -- WEB-3
update public.issues set assignee_id = t.pid('sara'), coassignee_ids = array[t.pid('omar'), t.pid('amna')] where key = 'WEB-3';
select t.superuser();
select t.eq('history says who, by name',
  (select string_agg(field || '=' || coalesce(to_value, '-'), ' ' order by field) from public.issue_events
    where issue_id = t.issue('WEB-3') and field in ('assignee', 'coassignees')),
  'assignee=Sara Iqbal coassignees=Omar Farooq, Amna Khan');
select t.eq('assignees are told, once each',
  (select string_agg(p.full_name || ':' || n.kind, ',' order by p.full_name) from public.notifications n join public.profiles p on p.id = n.recipient_id),
  'Amna Khan:assigned,Omar Farooq:assigned');
select t.eq('…and watch it', (select count(*) from public.issue_watchers where issue_id = t.issue('WEB-3')), 3::bigint);

delete from public.notifications;
delete from public.issue_watchers where profile_id = t.pid('omar');
select t.login('sara');
update public.issues set coassignee_ids = array[t.pid('omar')], priority = 'high' where key = 'WEB-3';
select t.superuser();
select t.eq('staying on, or being taken off, tells nobody', (select count(*) from public.notifications), 0::bigint);
select t.eq('…and an assignee who stopped watching isn''t made to again',
  (select count(*) from public.issue_watchers where issue_id = t.issue('WEB-3') and profile_id = t.pid('omar')), 0::bigint);

select t.login('amna');
update public.issues set assignee_id = t.pid('omar'), coassignee_ids = array[t.pid('sara')] where key = 'WEB-3';
select t.superuser();
select t.eq('owner and assignee swapped', t.on_it('WEB-3'), 'Omar:Sara');
select t.eq('…the new owner is told; the old one, still on it, isn''t',
  (select string_agg(p.full_name || ':' || n.kind, ',') from public.notifications n join public.profiles p on p.id = n.recipient_id), 'Omar Farooq:assigned');

-- ---------------- Chat ----------------
insert into vault.decrypted_secrets values ('functions_url', 'https://ref.supabase.co/functions/v1'), ('functions_secret', 's') on conflict do nothing;
insert into public.project_integrations (project_id, chat_webhook_url, chat_events)
values (t.project('WEB'), 'https://chat.googleapis.com/v1/spaces/X/messages?key=k', array['issue_assigned']);
delete from net.calls;
select t.login('amna');
update public.issues set coassignee_ids = array[t.pid('sara'), t.pid('amna')] where key = 'WEB-3';
select t.superuser();
select t.eq('Chat hears who was added, and that the owner is the same',
  (select string_agg((body ->> 'owner') || ' ' || (body ->> 'added'), ';') from net.calls where url like '%notify-chat'),
  'false ["' || t.pid('amna') || '"]');
delete from net.calls;
select t.login('amna');
update public.issues set coassignee_ids = '{}' where key = 'WEB-3';
select t.superuser();
select t.eq('…and nothing when people are only taken off', (select count(*) from net.calls where url like '%notify-chat'), 0::bigint);

-- ---------------- an import ----------------
select set_config('app.importing', 'on', false), set_config('test.uid', '', false);
insert into public.issues (project_id, type_id, title, number, coassignee_ids, place)
values (t.project('WEB'), t.type('Task'), 'From Jira', 40, array[t.pid('zara')], 'worklog');
select t.eq('an import keeps an assignee who has since left', t.on_it('WEB-40'), '-:Zara');
