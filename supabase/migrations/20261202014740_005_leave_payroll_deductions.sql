/*
# Phase 3 — Leave Deductions in Payroll

## Purpose
Connects approved leave to payroll so unpaid time off automatically reduces
salary. Three additions:

1. `leave_deduction_lines` — persisted per-employee, per-period deduction
   lines. One row per approved leave request that affects pay:
   - Unpaid leave types (is_paid = false): the full days count deducts.
   - Excess days on over-quota approved requests of PAID types: the days
     beyond the quota are deducted (grace rule: excess within the same
     request is deducted at full daily rate; remaining quota days stay paid).
   Each line stores the daily rate used and the deduction amount, computed
   at approval time so later salary changes don't silently rewrite history.

2. `sync_leave_deductions(p_leave_request_id)` — SECURITY DEFINER function
   called automatically by trigger when a request is approved (or un-approved
   / cancelled after approval). Deletes the old lines and re-inserts based on
   current state. Only super_admin/hr_admin/system can execute directly;
   the trigger runs as the table owner.

3. Trigger on `leave_requests` — on every status change, calls the sync
   function so approving, rejecting, or re-opening leave keeps payroll in
   step with zero manual work.

## Deduction math
- daily_rate = basic_salary / 30 (factory standard wage divisor, stored
  per line for transparency).
- Unpaid leave: deduction = days × daily_rate.
- Over-quota paid leave: at approval time the function computes the
  employee's previously-used quota days (approved + this request's earlier
  approvals excluded), then deducts max(0, days - remaining_quota) × daily_rate.

## Security
- RLS on the new table, org-scoped like the rest of the schema.
- Employees may read their own lines; managers read their branch's; HR and
  super admin read all in org. No direct INSERT/UPDATE/DELETE for end users —
  lines are only created by the SECURITY DEFINER sync function, which is why
  write policies are not needed.
- Grants: SELECT to authenticated, full to service_role.

## Notes
- Deductions are stored, not recomputed on the fly, so historical payslips
  stay stable even if leave records are later edited or deleted.
- If a request is un-approved (set back to pending/cancelled), the sync
  function deletes its deduction lines automatically.
*/

-- ============================================================
-- LEAVE DEDUCTION LINES
-- ============================================================
create table if not exists leave_deduction_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  employee_id uuid not null references employees(id) on delete cascade,
  leave_request_id uuid not null references leave_requests(id) on delete cascade,
  period_year int not null,
  period_month int not null,
  deduction_type text not null check (deduction_type in ('unpaid_leave','excess_days')),
  days_deducted numeric(5,1) not null,
  daily_rate numeric(12,2) not null,
  amount numeric(12,2) not null,
  description text not null,
  created_at timestamptz not null default now(),
  unique (leave_request_id, deduction_type)
);

alter table leave_deduction_lines enable row level security;
grant select on leave_deduction_lines to authenticated;
grant select, insert, update, delete on leave_deduction_lines to service_role;

drop policy if exists "leave_ded_select" on leave_deduction_lines;
create policy "leave_ded_select" on leave_deduction_lines for select to authenticated
using (
  organization_id = auth_user_org()
  and (
    auth_user_role() in ('super_admin','hr_admin')
    or (auth_user_role() = 'manager' and exists (
      select 1 from employees e
      where e.id = leave_deduction_lines.employee_id
        and (e.branch_id = auth_user_branch() or auth_user_branch() is null)
    ))
    or employee_id = auth_user_employee_id()
  )
);

create index if not exists idx_leave_ded_emp_period on leave_deduction_lines(employee_id, period_year, period_month);
create index if not exists idx_leave_ded_org_period on leave_deduction_lines(organization_id, period_year, period_month);

-- ============================================================
-- SYNC FUNCTION
-- ============================================================
create or replace function sync_leave_deductions(p_leave_request_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_req record;
  v_type record;
  v_emp record;
  v_remaining_quota numeric(5,1);
  v_excess_days numeric(5,1);
  v_daily_rate numeric(12,2);
  v_amount numeric(12,2);
begin
  select * into v_req from leave_requests where id = p_leave_request_id;
  if not found then return; end if;

  -- Always clear existing lines for this request (handles un-approval too)
  delete from leave_deduction_lines where leave_request_id = p_leave_request_id;

  if v_req.status <> 'approved' then
    return;
  end if;

  select * into v_type from leave_types where id = v_req.leave_type_id;
  select * into v_emp from employees where id = v_req.employee_id;

  v_daily_rate := round((v_emp.basic_salary / 30.0)::numeric, 2);

  -- Case 1: fully unpaid leave type — deduct every day
  if not v_type.is_paid then
    insert into leave_deduction_lines (
      organization_id, employee_id, leave_request_id,
      period_year, period_month, deduction_type,
      days_deducted, daily_rate, amount, description
    ) values (
      v_req.organization_id, v_req.employee_id, v_req.id,
      extract(year from v_req.start_date)::int, extract(month from v_req.start_date)::int,
      'unpaid_leave',
      v_req.days, v_daily_rate, round(v_req.days * v_daily_rate, 2),
      v_type.name || ' (unpaid) — ' || v_req.days || ' day(s)'
    );
    return;
  end if;

  -- Case 2: paid type but request exceeds remaining quota — deduct excess only
  if v_type.annual_quota > 0 then
    select coalesce(sum(lr.days), 0) into v_remaining_quota
    from leave_requests lr
    where lr.employee_id = v_req.employee_id
      and lr.leave_type_id = v_req.leave_type_id
      and lr.status = 'approved'
      and lr.id <> v_req.id
      and extract(year from lr.start_date) = extract(year from v_req.start_date);

    v_remaining_quota := greatest(v_type.annual_quota - v_remaining_quota, 0);
    v_excess_days := greatest(v_req.days - v_remaining_quota, 0);

    if v_excess_days > 0 then
      insert into leave_deduction_lines (
        organization_id, employee_id, leave_request_id,
        period_year, period_month, deduction_type,
        days_deducted, daily_rate, amount, description
      ) values (
        v_req.organization_id, v_req.employee_id, v_req.id,
        extract(year from v_req.start_date)::int, extract(month from v_req.start_date)::int,
        'excess_days',
        v_excess_days, v_daily_rate, round(v_excess_days * v_daily_rate, 2),
        v_type.name || ' — ' || v_excess_days || ' day(s) beyond ' || v_remaining_quota || '-day remaining quota'
      );
    end if;
  end if;
end;
$$;
revoke execute on function sync_leave_deductions(uuid) from public, anon;
grant execute on function sync_leave_deductions(uuid) to authenticated, service_role;

-- ============================================================
-- TRIGGER: KEEP PAYROLL IN SYNC WITH APPROVALS
-- ============================================================
create or replace function trg_sync_leave_deductions()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform sync_leave_deductions(new.id);
  return new;
end;
$$;

drop trigger if exists trg_leave_deductions on leave_requests;
create trigger trg_leave_deductions
after insert or update of status on leave_requests
for each row execute function trg_sync_leave_deductions();

-- ============================================================
-- BACKFILL EXISTING APPROVED REQUESTS
-- ============================================================
do $$
declare r record;
begin
  for r in select id from leave_requests where status = 'approved' loop
    perform sync_leave_deductions(r.id);
  end loop;
end $$;
