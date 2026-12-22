-- Todos and their lists: a todo in your Inbox or on a list of yours is yours
-- alone; a shared list is worked on by everyone on it, and only they can be
-- assigned its todos. People are told of a list shared with them and a todo
-- assigned to them.

create function t.list(p_name text) returns uuid language sql stable security definer as
  $$ select id from public.todo_lists where name = p_name $$;
create function t.todo(p_title text) returns uuid language sql stable security definer as
  $$ select id from public.todos where title = p_title $$;
-- A todo as it is, whoever may see it: owner | list | assignee.
create function t.todo_is(p_title text) returns text language sql stable security definer as $$
  select concat_ws('|', split_part(lower(o.full_name), ' ', 1), coalesce(l.name, 'Inbox'), split_part(lower(a.full_name), ' ', 1))
    from public.todos t join public.profiles o on o.id = t.owner_id
    left join public.todo_lists l on l.id = t.list_id left join public.profiles a on a.id = t.assignee_id
   where t.title = p_title $$;
-- What someone was told, oldest first, and forgets it.
create function t.told(p_name text) returns text language plpgsql security definer as $$
declare v text;
begin
  select string_agg(concat_ws(':', n.kind, split_part(lower(a.full_name), ' ', 1), n.detail), ',' order by n.detail) into v
    from public.notifications n left join public.profiles a on a.id = n.actor_id where n.recipient_id = t.pid(p_name);
  delete from public.notifications where recipient_id = t.pid(p_name);
  return coalesce(v, '');
end $$;
grant execute on function t.told(text), t.list(text), t.todo(text), t.todo_is(text) to authenticated, anon;

select t.login('sara');
select t.new_issue('WEB', 'Hero image');

-- ---------------- your own ----------------
insert into public.todos (title) values ('Sara only');
select t.eq('a todo starts in the Inbox of whoever wrote it', t.todo_is('Sara only'), 'sara|Inbox');
select t.throws('nobody can be put on a single todo any more', $$insert into public.todos (title, shared_with) values ('x', array[t.pid('omar')])$$,
  '22023', 'shared through lists');
insert into public.todos (title, assignee_id) values ('Unlisted', t.pid('omar'));
select t.eq('…nor assigned one on no list', t.todo_is('Unlisted'), 'sara|Inbox');
insert into public.todo_lists (name) values ('  Work  ');
select t.eq('a list is yours, its name trimmed',
  (select owner_id::text || '|' || name from public.todo_lists), t.pid('sara')::text || '|Work');
select t.throws('…one name once per person, whatever its case',
  $$insert into public.todo_lists (name) values ('work')$$, '23505');
select t.throws('…and only a valid colour', $$insert into public.todo_lists (name, color) values ('Home', 'red')$$, '23514');
select t.throws('a list keeps its owner', $$update public.todo_lists set owner_id = t.pid('omar')$$, '42501');
insert into public.todos (title, list_id) values ('Book the venue', t.list('Work'));
select t.throws('a todo keeps its owner', $$update public.todos set owner_id = t.pid('omar')$$, '42501');

select t.login('amna');
select t.eq('your lists and todos stay private, even from admins',
  (select count(*) from public.todo_lists) + (select count(*) from public.todos), 0::bigint);
select t.throws('…nobody else adds to them', $$insert into public.todos (title, list_id) values ('x', t.list('Work'))$$, '42501', 'not on that list');

-- ---------------- a shared list ----------------
select t.login('sara');
insert into public.todo_lists (name, shared_with)
values ('Launch', array[t.pid('omar'), t.pid('omar'), t.pid('sara'), t.pid('zara'), t.pid('hina')]);
select t.eq('a list''s people: active ones, each once, never its owner',
  (select array(select unnest(shared_with) order by 1) from public.todo_lists where name = 'Launch'),
  array(select unnest(array[t.pid('omar'), t.pid('hina')]) order by 1));
select t.eq('the people on a new list are told', t.told('omar') || '|' || t.told('hina') || '|' || t.told('sara') || '|' || t.told('zara'),
  'list_shared:sara:Launch|list_shared:sara:Launch||');
insert into public.todos (title, list_id, assignee_id) values ('Pick the photo', t.list('Launch'), t.pid('omar'));
select t.eq('someone assigned a todo is told', t.told('omar'), 'todo_assigned:sara:Pick the photo');
update public.todos set due_on = '2026-10-30' where title = 'Pick the photo';
select t.eq('…once, not again for other changes', t.told('omar'), '');
insert into public.todos (title, list_id) values ('Write the copy', t.list('Launch'));
select t.throws('only people on the list can be assigned',
  $$update public.todos set assignee_id = t.pid('amna') where title = 'Pick the photo'$$, '23514', 'Only people on the list');
select t.throws('…from the start too',
  $$insert into public.todos (title, list_id, assignee_id) values ('x', t.list('Launch'), t.pid('zara'))$$, '23514');

select t.login('omar');
select t.eq('someone on a list sees it', (select string_agg(name, ',') from public.todo_lists), 'Launch');
select t.eq('…and everything on it, nothing else', (select string_agg(title, ',' order by title) from public.todos), 'Pick the photo,Write the copy');
select t.eq('…changes and ticks off any of it',
  t.rows($$update public.todos set title = 'Write all the copy', done_at = now() where title = 'Write the copy'$$), 1::bigint);
select t.eq('…assigns it', t.rows($$update public.todos set assignee_id = t.pid('hina') where title = 'Write all the copy'$$), 1::bigint);
select t.eq('…who is told', t.told('hina'), 'todo_assigned:omar:Write all the copy');
insert into public.todos (title, list_id, assignee_id) values ('Order the banners', t.list('Launch'), t.pid('omar'));
select t.eq('…not of what you give yourself', t.told('omar'), '');
select t.eq('…and adds to it', t.todo_is('Order the banners'), 'omar|Launch|omar');
select t.eq('…but can''t rename it, change its people or delete it',
  t.rows($$update public.todo_lists set name = 'Mine'$$) + t.rows($$update public.todo_lists set shared_with = '{}'$$) +
  t.rows($$delete from public.todo_lists$$), 0::bigint);
select t.throws('…nor put a todo on a list they aren''t on',
  $$update public.todos set list_id = t.list('Work') where title = 'Order the banners'$$, '42501', 'not on that list');

select t.login('amna');
select t.eq('someone not on it sees nothing, admins included',
  (select count(*) from public.todo_lists) + (select count(*) from public.todos), 0::bigint);
select t.eq('…and changes nothing', t.rows($$update public.todos set title = 'x' where id = t.todo('Pick the photo')$$), 0::bigint);

select t.throws('…nor add themselves', $$select public.todo_list_add_people(t.list('Launch'), array[t.pid('amna')])$$, '42501', 'not on that list');

-- ---------------- adding people ----------------
select t.login('omar');
select t.eq('anyone on a list adds people; inactive ones don''t count, nobody goes',
  (select array(select unnest((public.todo_list_add_people(t.list('Launch'), array[t.pid('amna'), t.pid('zara'), t.pid('sara')])).shared_with) order by 1)),
  array(select unnest(array[t.pid('omar'), t.pid('hina'), t.pid('amna')]) order by 1));
select t.eq('…only who is new is told, and by whom', t.told('amna') || '|' || t.told('hina') || '|' || t.told('sara'), 'list_shared:omar:Launch||');
select t.login('amna');
select t.eq('…and they see it', (select count(*) from public.todos), 3::bigint);
select public.todo_list_leave(t.list('Launch'));

-- ---------------- moving ----------------
select t.login('omar');
insert into public.todo_lists (name) values ('Work');
update public.todos set list_id = (select id from public.todo_lists where name = 'Work') where title = 'Order the banners';
select t.eq('what you added you can take to a list of your own; one of your lists can share a name with someone else''s',
  t.todo_is('Order the banners'), 'omar|Work|omar');
update public.todos set list_id = t.list('Launch') where title = 'Order the banners';
select t.eq('…and back', t.todo_is('Order the banners'), 'omar|Launch|omar');
select t.login('sara');
update public.todos set list_id = null where title = 'Order the banners';
select t.eq('anyone on the list takes a todo off it: it''s theirs, assigned to nobody', t.todo_is('Order the banners'), 'sara|Inbox');
update public.todos set list_id = (select id from public.todo_lists where name = 'Work') where title = 'Pick the photo';
select t.eq('…moved to a list the assignee isn''t on, it''s nobody''s', t.todo_is('Pick the photo'), 'sara|Work');
update public.todos set list_id = t.list('Launch'), assignee_id = t.pid('omar') where title = 'Pick the photo';
select t.login('omar');
update public.todos set list_id = null where title = 'Pick the photo';
select t.eq('…not only its owner', t.todo_is('Pick the photo'), 'omar|Inbox');
update public.todos set list_id = t.list('Launch') where title = 'Pick the photo';
select t.login('sara');
update public.todos set list_id = null where title = 'Pick the photo';
update public.todos set list_id = t.list('Launch'), assignee_id = t.pid('omar') where title = 'Pick the photo';

-- ---------------- people coming and going ----------------
select t.login('omar');
insert into public.todos (title, list_id, assignee_id) values ('Hire a florist', t.list('Launch'), t.pid('omar'));
select t.login('hina');
insert into public.todos (title, list_id) values ('Call the caterer', t.list('Launch'));
select public.todo_list_leave(t.list('Launch'));
select t.eq('someone on a list leaves it with todo_list_leave',
  (select count(*) from public.todo_lists) + (select count(*) from public.todos), 0::bigint);
select t.eq('…what they added stays, as the list owner''s', t.todo_is('Call the caterer'), 'sara|Launch');
select t.eq('…what was assigned to them is nobody''s', t.todo_is('Write all the copy'), 'sara|Launch');
select t.login('sara');
select t.eq('…others keep theirs', t.todo_is('Hire a florist'), 'omar|Launch|omar');
update public.todo_lists set shared_with = '{}' where name = 'Launch';
select t.eq('someone taken off a list leaves the same way', t.todo_is('Hire a florist'), 'sara|Launch');
select t.login('omar');
select t.eq('…and sees none of it', (select count(*) from public.todos), 0::bigint);

-- ---------------- deleting ----------------
select t.login('sara');
update public.todo_lists set shared_with = array[t.pid('omar')] where name = 'Launch';
select t.login('omar');
insert into public.todos (title, list_id, assignee_id) values ('Rent a van', t.list('Launch'), t.pid('sara'));
insert into public.todos (title, list_id) values ('Buy tape', t.list('Launch'));
select t.eq('whoever is on a list deletes its todos, their own', t.rows($$delete from public.todos where title = 'Buy tape'$$), 1::bigint);
insert into public.todos (title, list_id) values ('Buy glue', t.list('Launch'));
select t.login('sara');
insert into public.todos (title, list_id) values ('Buy string', t.list('Launch'));
select t.eq('…and anyone else''s', t.rows($$delete from public.todos where title = 'Buy glue'$$), 1::bigint);
select t.login('omar');
select t.eq('…the owner''s too', t.rows($$delete from public.todos where title = 'Buy string'$$), 1::bigint);
select t.login('sara');
select t.told('omar'), t.told('sara');
update public.todos set assignee_id = t.pid('omar') where title = 'Rent a van';
delete from public.todo_lists where name = 'Launch';
select t.eq('a deleted list''s todos go back to the Inbox of whoever added them', t.todo_is('Rent a van'), 'omar|Inbox');
select t.eq('…what people were told about it goes', t.told('omar'), '');
select t.eq('…the owner''s own to theirs', t.todo_is('Pick the photo'), 'sara|Inbox');

-- ---------------- issues and projects ----------------
select t.login('hina');
select t.throws('a todo can''t be tied to an issue you can''t see',
  $$insert into public.todos (title, issue_id) values ('x', t.issue('WEB-1'))$$, '42501', 'tie a todo');
select t.login('sara');
insert into public.todo_lists (name, shared_with) values ('Event', array[t.pid('hina')]);
insert into public.todos (title, issue_id, project_id, list_id) values ('Crop it', t.issue('WEB-1'), t.project('OPS'), t.list('Event'));
select t.eq('an issue''s todo is in the issue''s project',
  (select project_id from public.todos where title = 'Crop it'), t.project('WEB'));
select t.login('hina');
select t.eq('someone on the list can change it without seeing the issue',
  t.rows($$update public.todos set done_at = now() where title = 'Crop it'$$), 1::bigint);
select t.throws('a todo can''t be tied to a project you can''t see',
  $$insert into public.todos (title, project_id) values ('x', t.project('WEB'))$$, '42501', 'tie a todo to that project');
select t.eq('…but an open one is fine',
  t.rows($$insert into public.todos (title, project_id) values ('Rota', t.project('OPS'))$$), 1::bigint);

-- ---------------- the previous build ----------------
select t.eq('it still reads where a todo sits', (select list_id from public.todo_places where todo_id = t.todo('Crop it')), t.list('Event'));
select t.throws('…and nobody writes that by hand', $$delete from public.todo_places$$, '42501');
select public.todo_move(t.todo('Rota'), t.list('Event'));
select t.eq('…files a todo with todo_move', t.todo_is('Rota'), 'hina|Event');
select t.eq('…which keeps the copy', (select count(*) from public.todo_places), 2::bigint);
select public.todo_move(t.todo('Rota'), null);
select t.eq('…both ways', (select count(*) from public.todo_places)::text || t.todo_is('Rota'), '1hina|Inbox');
select t.throws('…under the same rules', $$select public.todo_move(t.todo('Sara only'), null)$$, '42501', 'can''t move');
select t.throws('…and is told where leaving went', $$select public.todo_leave(t.todo('Crop it'))$$, '22023', 'leave the list');

select t.as_anon();
select t.throws('nothing for the anonymous key', $$select count(*) from public.todos$$, '42501');
select t.throws('…nor its lists', $$select count(*) from public.todo_lists$$, '42501');
select t.throws('…nor leaving one', $$select public.todo_list_leave(null)$$, '42501');
select t.throws('…nor adding people', $$select public.todo_list_add_people(null, '{}')$$, '42501');
select t.login('sara');
select t.throws('nobody sends these by hand', $$select public.notify_todo_people(array[t.pid('omar')], 'list_shared', null, null, 'x')$$, '42501');
