-- Sign-in PINs for technicians and office staff (cloud mode). Additive and re-runnable: one new table and one
-- function; no existing table or row is changed.
-- Only the ops-admin Edge Function (service key) reads or writes this table: RLS is on and there are no policies,
-- so devices (anon / authenticated) can never read a PIN hash, not even their own.
--   pin_hash     "p1$<salt>$<sha256(salt:pin)>" (never the PIN itself)
--   fails        wrong PINs since the last good one; 5 locks the account until the admin gives a new PIN
--   must_change  the person chooses his own PIN at the next sign-in (set when the admin creates or resets it)
-- emp_no / name are the person's number and display name for the sign-in list (shown only to devices that hold the
-- company's join key from the invitation link).

create table if not exists public.ops_pins (
  company_id text not null references public.ops_companies(id) on delete cascade,
  emp_id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  emp_no text not null default '',
  name jsonb not null default '{}'::jsonb,
  pin_hash text not null check (pin_hash like 'p1$%'),
  fails integer not null default 0 check (fails >= 0),
  must_change boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (company_id, emp_id)
);
alter table public.ops_pins enable row level security;
revoke all on table public.ops_pins from public, anon, authenticated;
grant select, insert, update, delete on table public.ops_pins to service_role;

-- One sign-in attempt: counts it first (atomically), so parallel guesses can never pass the 5-try limit.
create or replace function public.ops_pin_attempt(p_company text, p_emp text) returns setof public.ops_pins
language sql volatile security definer set search_path = public as $$
  update public.ops_pins set fails = fails + 1, updated_at = now()
  where company_id = p_company and emp_id = p_emp
  returning *;
$$;
revoke all on function public.ops_pin_attempt(text, text) from public, anon, authenticated;
grant execute on function public.ops_pin_attempt(text, text) to service_role;
