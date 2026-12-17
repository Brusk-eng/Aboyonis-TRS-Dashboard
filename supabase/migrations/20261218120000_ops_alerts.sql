-- Daily alerts: every technician event (start, progress, delay, safety, "I need something", finish, a day of his
-- timesheet, his month sent, a leave request, a certificate photo) becomes one alert for the people who answer for him.
-- Additive and re-runnable: two new tables and one function; no existing table or row is changed.
--   ops_alerts        one row per alert, stored by day. body = { id, type, prio, emp, jobId, wbs, site, day, at, by,
--                     sum (short summary: no pay data, no photo), link (the record to open), decide }
--   ops_alert_states  each person's state of an alert: read / handled (no row = new)
-- Writes happen only through the ops-sync Edge Function (service key). It decides who receives an alert (the person's
-- approver and backup approver, his team's department, HSE for safety, HR for leave and certificates, admins and
-- management) on every read; see alertSees in supabase/functions/_shared/sync-logic.js.
-- RLS: devices never write. Direct reads: alerts only by full readers (admins / management, like ops_actions);
-- states only one's own.
-- Retention: 90 days. ops-sync deletes older alerts now and then; public.ops_alert_prune(90) does it for every company
-- (e.g. from a nightly pg_cron job: select public.ops_alert_prune(90);).

create table if not exists public.ops_alerts (
  company_id text not null references public.ops_companies(id) on delete cascade,
  id         text not null check (length(id) between 1 and 120),
  day        date not null,
  at         timestamptz not null,
  type       text not null check (type in ('start', 'progress', 'delay', 'safety', 'help', 'finish', 'timesheet', 'leave', 'cert')),
  prio       text not null default 'normal' check (prio in ('high', 'medium', 'normal')),
  emp_id     text not null,
  job_id     text,
  body       jsonb not null,
  created_at timestamptz not null default now(),
  primary key (company_id, id)
);
create index if not exists ops_alerts_company_day on public.ops_alerts(company_id, day, at);

create table if not exists public.ops_alert_states (
  company_id text not null,
  alert_id   text not null,
  user_id    uuid not null references auth.users(id) on delete cascade,
  state      text not null check (state in ('read', 'handled')),
  updated_at timestamptz not null default now(),
  primary key (company_id, alert_id, user_id),
  foreign key (company_id, alert_id) references public.ops_alerts(company_id, id) on delete cascade
);
create index if not exists ops_alert_states_user on public.ops_alert_states(user_id, company_id);

alter table public.ops_alerts enable row level security;
alter table public.ops_alert_states enable row level security;
revoke insert, update, delete on table public.ops_alerts from public, anon, authenticated;
revoke insert, update, delete on table public.ops_alert_states from public, anon, authenticated;
grant select, insert, update, delete on table public.ops_alerts to service_role;
grant select, insert, update, delete on table public.ops_alert_states to service_role;

drop policy if exists ops_alerts_read on public.ops_alerts;
create policy ops_alerts_read on public.ops_alerts for select to authenticated using (public.ops_is_full_reader(company_id));
drop policy if exists ops_alert_states_read on public.ops_alert_states;
create policy ops_alert_states_read on public.ops_alert_states for select to authenticated using (user_id = auth.uid());
-- No insert/update/delete policies: clients cannot write directly.

-- Set states in one call; "handled" is never turned back into "read".
create or replace function public.ops_alert_set_states(p_rows jsonb) returns void
language sql volatile security definer set search_path = public as $$
  insert into public.ops_alert_states (company_id, alert_id, user_id, state, updated_at)
  select r->>'company_id', r->>'alert_id', (r->>'user_id')::uuid, r->>'state', coalesce((r->>'updated_at')::timestamptz, now())
  from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) r
  on conflict (company_id, alert_id, user_id) do update
    set state = case when public.ops_alert_states.state = 'handled' then 'handled' else excluded.state end,
        updated_at = excluded.updated_at;
$$;
revoke all on function public.ops_alert_set_states(jsonb) from public, anon, authenticated;
grant execute on function public.ops_alert_set_states(jsonb) to service_role;

-- Retention: delete alerts older than p_days (their states go with them).
create or replace function public.ops_alert_prune(p_days integer default 90) returns integer
language plpgsql volatile security definer set search_path = public as $$
declare n integer;
begin
  delete from public.ops_alerts where day < current_date - greatest(coalesce(p_days, 90), 7);
  get diagnostics n = row_count;
  return n;
end
$$;
revoke all on function public.ops_alert_prune(integer) from public, anon, authenticated;
grant execute on function public.ops_alert_prune(integer) to service_role;
