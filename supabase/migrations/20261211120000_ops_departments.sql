-- ERP stage 1: departments (Operations, Workshop, HSE, Admin/HR, Finance, Management).
-- Each membership gets a department. Members saved before this migration receive 'mgmt' (full access, exactly as
-- before); no existing row is otherwise changed and nothing is deleted. Re-runnable.
-- Write rules per department live in the ops-sync Edge Function (supabase/functions/_shared/sync-logic.js), which
-- also filters what each member receives. Here, direct reads of the raw action log and snapshots (which hold every
-- department's data) are limited to full readers: admins and the management department.

alter table public.ops_members add column if not exists dept text not null default 'mgmt';
alter table public.ops_members drop constraint if exists ops_members_dept_check;
alter table public.ops_members add constraint ops_members_dept_check check (dept in ('ops', 'workshop', 'hse', 'hr', 'finance', 'mgmt'));

create or replace function public.ops_is_full_reader(p_company text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.ops_members m
    where m.company_id = p_company and m.user_id = auth.uid()
      and (m.role = 'admin' or (m.role in ('supervisor', 'viewer') and m.dept = 'mgmt'))
  )
$$;
grant execute on function public.ops_is_full_reader(text) to authenticated;

drop policy if exists ops_actions_read on public.ops_actions;
create policy ops_actions_read on public.ops_actions for select to authenticated using (public.ops_is_full_reader(company_id));
drop policy if exists ops_snapshots_read on public.ops_snapshots;
create policy ops_snapshots_read on public.ops_snapshots for select to authenticated using (public.ops_is_full_reader(company_id));
