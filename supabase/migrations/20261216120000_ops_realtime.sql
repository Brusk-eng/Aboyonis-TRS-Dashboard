-- Real-time updates (Supabase Realtime, private channels). Additive and re-runnable: it changes no table and no row.
-- Devices join private topics; Supabase checks these policies on realtime.messages when a device joins or sends.
--   ops:<cid>:all          read: admins and management (full readers)
--   ops:<cid>:dept:<dept>  read: supervisors / viewers of that department
--   ops:<cid>:emp:<empId>  read: that technician only
--   ops:<cid>:office       read + send: every non-technician member (presence "online now", follow-me)
-- Change signals on the first three are sent only by the ops-sync Edge Function (service key). They carry
-- { module, id, action, by, at } and never record data; devices then pull through ops-sync with their own rules.
-- Same rule as rtCanJoin in supabase/functions/_shared/sync-logic.js (a test keeps them equal).
-- Also set Realtime → Settings → "Allow public access" OFF so only private channels are used.

create or replace function public.ops_rt_can(p_topic text, p_write boolean default false) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  m record;
  parts text[];
  kind text;
  arg text;
begin
  if p_topic is null or p_topic !~ '^ops:[A-Za-z0-9_-]{2,64}:(all|office|dept:[A-Za-z0-9_.-]{1,80}|emp:[A-Za-z0-9_.-]{1,80})$' then
    return false;
  end if;
  parts := string_to_array(p_topic, ':');
  kind := parts[3];
  arg := coalesce(parts[4], '');
  select role, dept, emp_id into m from public.ops_members where company_id = parts[2] and user_id = auth.uid();
  if not found then return false; end if;
  if kind = 'office' then return m.role <> 'tech'; end if;
  if p_write then return false; end if;
  if kind = 'all' then return m.role = 'admin' or (m.role in ('supervisor', 'viewer') and coalesce(m.dept, 'mgmt') = 'mgmt'); end if;
  if kind = 'dept' then return m.role in ('supervisor', 'viewer') and coalesce(m.dept, 'mgmt') = arg; end if;
  if kind = 'emp' then return m.role = 'tech' and m.emp_id is not null and m.emp_id = arg; end if;
  return false;
end
$$;
revoke all on function public.ops_rt_can(text, boolean) from public, anon;
grant execute on function public.ops_rt_can(text, boolean) to authenticated;

-- Policies on realtime.messages (only where the Realtime schema exists, e.g. on Supabase).
do $$
begin
  if to_regclass('realtime.messages') is not null then
    execute 'drop policy if exists ops_rt_read on realtime.messages';
    execute $p$create policy ops_rt_read on realtime.messages for select to authenticated
      using (realtime.messages.extension in ('broadcast', 'presence') and public.ops_rt_can((select realtime.topic()), false))$p$;
    execute 'drop policy if exists ops_rt_send on realtime.messages';
    execute $p$create policy ops_rt_send on realtime.messages for insert to authenticated
      with check (realtime.messages.extension in ('broadcast', 'presence') and public.ops_rt_can((select realtime.topic()), true))$p$;
  end if;
end
$$;
