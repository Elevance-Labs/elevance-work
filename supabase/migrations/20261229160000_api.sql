-- One API for the whole app, instead of qa-api for tests alone: the `api`
-- Edge Function lets ChatGPT, Claude or a script work on a person's issues,
-- releases, tests, filters, todos and notes, as them.
--
-- An app connects by OAuth (Supabase Auth's OAuth server), or with an API
-- token the function turns into a short-lived session of the token's person.
-- Either way the session names its client (`client_id`), and through one:
--   * nobody is an admin: settings, people, webhooks and tokens stay the
--     app's (is_admin and can_admin_project say no; managing stays);
--   * nothing is deleted (a restrictive policy on every table that matters).
--
-- Tokens gain two scopes, `read` and `write`, for everything the person can
-- reach. Tokens made before keep `tests:*` and reach only tests, as they did.
-- qa_token_use and qa_role become api_token_use and api_token_role: deploy
-- the `api` function with this, then delete `qa-api`, which stops working.

-- Whether an app acts here for the person (ChatGPT, Claude, an API token),
-- rather than the person in el-work.
create function public.via_api()
returns boolean language sql stable set search_path = '' as $$
  select (auth.jwt() ->> 'client_id') is not null;
$$;
revoke execute on function public.via_api() from public, anon, authenticated;
grant execute on function public.via_api() to authenticated;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select not public.via_api() and coalesce(
    (select app_role = 'admin' from public.profiles where user_id = (select auth.uid()) and active),
    false);
$$;

create or replace function public.can_admin_project(p_project uuid)
returns boolean language sql stable set search_path = '' as $$
  select not public.via_api() and coalesce(public.project_role_of(p_project) = 'admin', false);
$$;

do $$
declare
  t text;
begin
  foreach t in array array['issues', 'comments', 'attachments', 'issue_web_links', 'documents', 'releases', 'release_approvers',
                           'saved_filters', 'todos', 'todo_lists', 'notes', 'note_labels', 'notifications',
                           'push_subscriptions', 'test_cases', 'test_results', 'test_runs'] loop
    execute format('create policy %I on public.%I as restrictive for delete to authenticated using (not (select public.via_api()))',
                   t || '_delete_not_via_api', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Tokens
-- ---------------------------------------------------------------------------
alter table public.api_tokens drop constraint api_tokens_scopes_check;
alter table public.api_tokens add constraint api_tokens_scopes_check
  check (cardinality(scopes) > 0 and scopes <@ array['read', 'write', 'tests:read', 'tests:write']);
-- A token for one project (a CI token always is) reaches only its tests.
alter table public.api_tokens add constraint api_tokens_project_check
  check (project_id is null or not scopes && array['read', 'write']);

create or replace function public.api_token_create(
  p_name text, p_project uuid default null, p_ci boolean default false,
  p_scopes text[] default '{tests:read,tests:write}', p_days integer default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_me    uuid := public.current_profile_id();
  v_token text;
  v_id    uuid;
begin
  if v_me is null or public.via_api() then
    raise exception 'Sign in to Elevance Work to make a token.' using errcode = '42501';
  end if;
  if p_ci then
    if p_project is null or not public.can_admin_project(p_project) then
      raise exception 'Only a project admin can make its CI tokens.' using errcode = '42501';
    end if;
  elsif p_project is not null and not public.can_view_project(p_project) then
    raise exception 'You can''t make a token for that project.' using errcode = '42501';
  end if;
  if p_project is not null and p_scopes && array['read', 'write'] then
    raise exception 'A token for one project reaches only its tests.' using errcode = '22023';
  end if;
  if p_days is not null and p_days not between 1 and 366 then
    raise exception 'A token lasts from 1 to 366 days, or until revoked.' using errcode = '22023';
  end if;
  -- 64 hex characters from two random UUIDs (244 random bits).
  v_token := 'elw_' || encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8')), 'hex');
  insert into public.api_tokens (profile_id, project_id, name, prefix, token_hash, scopes, created_by, expires_at)
  values (case when p_ci then null else v_me end, p_project, trim(p_name), left(v_token, 12),
          encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), p_scopes, v_me,
          case when p_days is not null then now() + make_interval(days => p_days) end)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'token', v_token, 'prefix', left(v_token, 12));
end;
$$;

drop function public.qa_token_use(text);
drop function public.qa_role(uuid, uuid);

-- For the api function (service role): the token, if it may be used now, and
-- the auth user it acts as.
create function public.api_token_use(p_token text)
returns table (id uuid, profile_id uuid, user_id uuid, project_id uuid, scopes text[])
language plpgsql security definer set search_path = '' as $$
declare
  v      public.api_tokens;
  v_user uuid;
begin
  select * into v from public.api_tokens t
   where t.token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
     and t.revoked_at is null and (t.expires_at is null or t.expires_at > now());
  if not found then
    return;
  end if;
  if v.profile_id is not null then
    select p.user_id into v_user from public.profiles p where p.id = v.profile_id and p.active;
    if not found then
      return;
    end if;
  end if;
  if v.last_used_at is null or v.last_used_at < now() - interval '1 minute' then
    update public.api_tokens t set last_used_at = now() where t.id = v.id;
  end if;
  return query select v.id, v.profile_id, v_user, v.project_id, v.scopes;
end;
$$;

-- For the api function (service role): what a token may do in a project. A
-- person's is their own role there (role_in_project); a CI token is a member
-- of its own project (a viewer once it is archived) and nothing elsewhere.
create function public.api_token_role(p_token uuid, p_project uuid)
returns public.project_role language sql stable security definer set search_path = '' as $$
  select case
    when t.project_id is not null and t.project_id <> p_project then null
    when t.profile_id is not null then public.role_in_project(t.profile_id, p_project)
    when p.archived_at is not null then 'viewer'::public.project_role
    else 'member'::public.project_role
  end
  from public.api_tokens t
  join public.projects p on p.id = p_project
  where t.id = p_token;
$$;

revoke execute on function public.api_token_use(text), public.api_token_role(uuid, uuid) from public, anon, authenticated;

-- An app acting for you doesn't get your notifications sent anywhere.
create or replace function public.save_push_subscription(
  p_endpoint text, p_p256dh text, p_auth text, p_device text default null,
  p_refresh_only boolean default false)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_me    uuid := public.current_profile_id();
  v_owner uuid;
begin
  -- An app acting for you (via_api) doesn't get your notifications sent anywhere.
  if v_me is null or public.via_api() then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;

  if p_refresh_only then
    select profile_id into v_owner from public.push_subscriptions where endpoint = p_endpoint;
    if v_owner is null then
      return false;
    end if;
    if v_owner <> v_me then
      delete from public.push_subscriptions where endpoint = p_endpoint;
      return false;
    end if;
    update public.push_subscriptions
       set p256dh = p_p256dh, auth = p_auth, device = coalesce(left(p_device, 80), device)
     where endpoint = p_endpoint;
    return true;
  end if;

  insert into public.push_subscriptions (profile_id, endpoint, p256dh, auth, device)
  values (v_me, p_endpoint, p_p256dh, p_auth, left(p_device, 80))
  on conflict (endpoint) do update
    set profile_id = excluded.profile_id, p256dh = excluded.p256dh, auth = excluded.auth,
        device = excluded.device, created_at = now(), last_used_at = null;
  return true;
end;
$$;

-- The rules that say who wrote what name the function by its new name.
do $$
declare
  f regprocedure;
begin
  foreach f in array array['public.test_cases_guard()', 'public.test_results_guard()']::regprocedure[] loop
    execute replace(replace(pg_get_functiondef(f), '-- qa-api names', '-- The api function names'), 'the qa-api function', 'the api function');
  end loop;
end;
$$;
