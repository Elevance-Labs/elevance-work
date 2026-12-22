-- A project with sub-tasks couldn't be deleted ("tuple to be updated was
-- already modified..."): deleting the project deletes its issues, and each
-- issue's own trigger deleted its sub-tasks out from under that same delete.
-- The trigger now leaves them to it when the project is going.

create or replace function public.issues_delete_subtasks()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Its project is going, and takes every issue itself: deleting some of them
  -- from here too would fail the whole delete.
  if not exists (select 1 from public.projects where id = old.project_id) then
    return old;
  end if;
  delete from public.issues c
   using public.issue_types t
   where c.parent_id = old.id and t.id = c.type_id and t.level = 'subtask';
  return old;
end;
$$;
