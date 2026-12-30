-- Issue types can have a code icon (</>), for Refactor, and Refactor, Spike
-- and Improvement take their colours: blue, orange and Story's green. The
-- check only widens, and no type is given the new icon here: the previous
-- build can't draw it. Until a later migration does, the app shows Refactor
-- with it (workspaceRead).
alter table public.issue_types drop constraint issue_types_icon_check;
alter table public.issue_types add constraint issue_types_icon_check
  check (icon in ('epic', 'story', 'task', 'bug', 'subtask', 'spike', 'improvement', 'feature', 'code'));

update public.issue_types set color = '#2684ff' where lower(name) = 'refactor';
update public.issue_types set color = '#f79232' where lower(name) = 'spike';
update public.issue_types t set color = s.color from public.issue_types s
 where lower(t.name) = 'improvement' and lower(s.name) = 'story';
