-- ops.html cloud sync backend (Supabase / PostgreSQL)
-- Append-only action log per company + latest snapshot + locks + memberships (roles).
-- Writes happen ONLY through the Edge Functions ops-sync / ops-admin (service role), which enforce roles.
-- Row Level Security lets signed-in members read their own company (for future Realtime / reporting); no client writes.

create table if not exists public.ops_companies (
  id          text primary key check (id ~ '^[A-Za-z0-9_-]{2,64}$'),
  name        jsonb not null default '{}'::jsonb,
  settings    jsonb not null default '{}'::jsonb,
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now()
);

create table if not exists public.ops_members (
  company_id   text not null references public.ops_companies(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  role         text not null check (role in ('admin', 'supervisor', 'viewer', 'tech')),
  emp_id       text,
  display_name text,
  email        text,
  created_at   timestamptz not null default now(),
  primary key (company_id, user_id),
  check (role <> 'tech' or emp_id is not null)
);
create index if not exists ops_members_user on public.ops_members(user_id);

create table if not exists public.ops_actions (
  seq         bigserial primary key,
  company_id  text not null references public.ops_companies(id) on delete cascade,
  id          text not null,
  device_id   text,
  user_id     uuid references auth.users(id) on delete set null,
  type        text not null,
  payload     jsonb not null,
  at          timestamptz,
  by_name     text,
  received_at timestamptz not null default now(),
  unique (company_id, id)
);
create index if not exists ops_actions_company_seq on public.ops_actions(company_id, seq);

create table if not exists public.ops_locks (
  company_id text not null references public.ops_companies(id) on delete cascade,
  from_date  date not null,
  to_date    date not null,
  primary key (company_id, from_date, to_date)
);

create table if not exists public.ops_snapshots (
  company_id text primary key references public.ops_companies(id) on delete cascade,
  seq        bigint not null,
  snapshot   jsonb not null,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- RLS (read-only for members)
alter table public.ops_companies enable row level security;
alter table public.ops_members   enable row level security;
alter table public.ops_actions   enable row level security;
alter table public.ops_locks     enable row level security;
alter table public.ops_snapshots enable row level security;

create or replace function public.ops_is_member(p_company text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.ops_members m where m.company_id = p_company and m.user_id = auth.uid())
$$;

drop policy if exists ops_companies_read on public.ops_companies;
create policy ops_companies_read on public.ops_companies for select to authenticated using (public.ops_is_member(id));
drop policy if exists ops_members_read on public.ops_members;
create policy ops_members_read on public.ops_members for select to authenticated using (user_id = auth.uid());
drop policy if exists ops_actions_read on public.ops_actions;
create policy ops_actions_read on public.ops_actions for select to authenticated using (public.ops_is_member(company_id));
drop policy if exists ops_locks_read on public.ops_locks;
create policy ops_locks_read on public.ops_locks for select to authenticated using (public.ops_is_member(company_id));
drop policy if exists ops_snapshots_read on public.ops_snapshots;
create policy ops_snapshots_read on public.ops_snapshots for select to authenticated using (public.ops_is_member(company_id));
-- No insert/update/delete policies: clients cannot write directly.

-- ---------------------------------------------------------------- server-only functions (service role)
-- Serialise inserts per company so that seq order == commit order (readers paging by seq never skip a row).
create or replace function public.ops_insert_actions(p_company text, p_rows jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('ops:' || p_company));
  insert into public.ops_actions (company_id, id, device_id, user_id, type, payload, at, by_name)
  select p_company, r->>'id', r->>'device_id', nullif(r->>'user_id', '')::uuid, r->>'type', r->'payload',
         (r->>'at')::timestamptz, r->>'by_name'
  from jsonb_array_elements(p_rows) as r
  on conflict (company_id, id) do nothing;
end $$;

create or replace function public.ops_set_locks(p_company text, p_locks jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from public.ops_locks where company_id = p_company;
  insert into public.ops_locks (company_id, from_date, to_date)
  select distinct p_company, (l->>'from')::date, (l->>'to')::date from jsonb_array_elements(p_locks) as l;
end $$;

create or replace function public.ops_user_id_by_email(p_email text) returns uuid
language sql stable security definer set search_path = public, auth as $$
  select id from auth.users where lower(email) = lower(p_email) limit 1
$$;

revoke all on function public.ops_insert_actions(text, jsonb) from public, anon, authenticated;
revoke all on function public.ops_set_locks(text, jsonb)      from public, anon, authenticated;
revoke all on function public.ops_user_id_by_email(text)      from public, anon, authenticated;
grant execute on function public.ops_insert_actions(text, jsonb) to service_role;
grant execute on function public.ops_set_locks(text, jsonb)      to service_role;
grant execute on function public.ops_user_id_by_email(text)      to service_role;
grant execute on function public.ops_is_member(text) to authenticated;
