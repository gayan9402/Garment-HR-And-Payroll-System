/*
# Phase 3 — Overtime Management

## Purpose
Adds manual overtime logging with server-computed pay that flows into payroll.

1. `overtime_hours` table — one row per overtime entry: employee, work date,
   hours worked, hourly rate and amount (computed server-side), reason,
   and status (pending / approved / rejected).
2. `calculate_overtime_pay(p_employee_id, p_hours, p_work_date)` —
   SECURITY DEFINER function returning the hourly OT rate and total amount.
   Hourly OT rate = (basic_salary / 30 / 8) x multiplier from system_settings
   (overtime_rate_multiplier, default 1.5). Only employees whose shift is
   overtime-eligible can have OT logged.
3. `log_overtime(...)` — SECURITY DEFINER function that validates and inserts
   an OT entry with server-computed rate/amount. Only super_admin/hr_admin
   may log overtime. Duplicate entries for the same employee + date are
   rejected. All logging is audit-logged with write_audit_log.

## Pay rule
Amount is frozen at entry creation (like leave deductions) so later salary
changes do not silently rewrite logged overtime. Payroll reads approved +
pending entries.

## Security
- RLS org-scoped: employees read own, managers read their branch's, HR/super
  admin read all in org.
- No direct INSERT/UPDATE/DELETE for users — all writes go through the
  SECURITY DEFINER log function (or service_role), so rate/amount cannot be
  forged by the client.
- log_overtime is executable by authenticated (the function itself checks
  role); calculate function is readable for live rate preview in the UI.
*/

-- ============================================================
-- OVERTIME TABLE
-- ============================================================
create table if not exists overtime_hours (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  branch_id uuid references branches(id) on delete set null,
  employee_id uuid not null references employees(id) on delete cascade,
  work_date date not null,
  hours numeric(4,1) not null check (hours > 0 and hours <= 12),
  hourly_rate numeric(12,2) not null,
  amount numeric(12,2) not null,
  reason text not null,
  status text not null default 'approved' check (status in ('pending','approved','rejected')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table overtime_hours enable row level security;
grant select on overtime_hours to authenticated;
grant select, insert, update, delete on overtime_hours to service_role;

drop policy if exists "ot_select" on overtime_hours;
create policy "ot_select" on overtime_hours for select to authenticated
using (
  organization_id = auth_user_org()
  and (
    auth_user_role() in ('super_admin','hr_admin')
    or (auth_user_role() = 'manager' and (
      branch_id is null or branch_id = auth_user_branch()
      or exists (
        select 1 from employees e
        where e.id = overtime_hours.employee_id
        and (e.branch_id is null or e.branch_id = auth_user_branch())
      )
    ))
    or employee_id = auth_user_employee_id()
  )
);

create index if not exists idx_ot_emp_date on overtime_hours(employee_id, work_date desc);
create index if not exists idx_ot_org_period on overtime_hours(organization_id, work_date);

-- unique per employee + date to prevent double logging the same day
create unique index if not exists idx_ot_emp_date_unique on overtime_hours(employee_id, work_date);

-- ============================================================
-- PAY CALCULATION
-- ============================================================
create or replace function calculate_overtime_pay(
  p_employee_id uuid,
  p_hours numeric,
  p_work_date date default current_date
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_emp record;
  v_shift record;
  v_multiplier numeric(4,2);
  v_hourly_rate numeric(12,2);
begin
  select e.basic_salary, e.shift_id, s.overtime_eligible
  into v_emp
  from employees e
  left join shifts s on s.id = e.shift_id
  where e.id = p_employee_id and e.organization_id = auth_user_org();

  if not found then
    return jsonb_build_object('success', false, 'error', 'Employee not found in your organization');
  end if;

  if v_emp.overtime_eligible is not true then
    return jsonb_build_object('success', false, 'error', 'This employee''s shift is not eligible for overtime pay');
  end if;

  select (value)::numeric into v_multiplier
  from system_settings
  where organization_id = auth_user_org() and key = 'overtime_rate_multiplier'
  limit 1;
  v_multiplier := coalesce(v_multiplier, 1.5);

  -- hourly rate from monthly salary: salary / 30 working days / 8 hours/day
  v_hourly_rate := round((v_emp.basic_salary / 30.0 / 8.0 * v_multiplier)::numeric, 2);

  return jsonb_build_object(
    'success', true,
    'hourly_rate', v_hourly_rate,
    'multiplier', v_multiplier,
    'amount', round(v_hourly_rate * p_hours, 2)
  );
end;
$$;
revoke execute on function calculate_overtime_pay(uuid, numeric, date) from public, anon;
grant execute on function calculate_overtime_pay(uuid, numeric, date) to authenticated;

-- ============================================================
-- LOG OVERTIME (HR/admin only)
-- ============================================================
create or replace function log_overtime(
  p_employee_id uuid,
  p_work_date date,
  p_hours numeric,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org_id uuid;
  v_calc jsonb;
  v_id uuid;
  v_branch uuid;
begin
  if auth_user_role() not in ('super_admin','hr_admin') then
    return jsonb_build_object('success', false, 'error', 'Only HR administrators can log overtime');
  end if;

  v_org_id := auth_user_org();

  if p_hours is null or p_hours <= 0 or p_hours > 12 then
    return jsonb_build_object('success', false, 'error', 'Overtime hours must be between 0 and 12');
  end if;

  if p_work_date > current_date then
    return jsonb_build_object('success', false, 'error', 'Cannot log overtime for a future date');
  end if;

  if p_reason is null or length(trim(p_reason)) < 3 then
    return jsonb_build_object('success', false, 'error', 'A reason is required to log overtime');
  end if;

  if exists (
    select 1 from overtime_hours
    where employee_id = p_employee_id and work_date = p_work_date
  ) then
    return jsonb_build_object('success', false, 'error', 'Overtime is already logged for this employee on this date. Delete the existing entry first.');
  end if;

  select branch_id into v_branch from employees
  where id = p_employee_id and organization_id = v_org_id;

  v_calc := calculate_overtime_pay(p_employee_id, p_hours, p_work_date);
  if not (v_calc->>'success')::boolean then
    return jsonb_build_object('success', false, 'error', v_calc->>'error');
  end if;

  insert into overtime_hours (
    organization_id, branch_id, employee_id, work_date,
    hours, hourly_rate, amount, reason, status, created_by
  ) values (
    v_org_id, v_branch, p_employee_id, p_work_date,
    p_hours, (v_calc->>'hourly_rate')::numeric, (v_calc->>'amount')::numeric,
    trim(p_reason), 'approved', auth.uid()
  )
  returning id into v_id;

  perform write_audit_log(
    'log_overtime',
    'overtime',
    v_id,
    null,
    jsonb_build_object(
      'employee_id', p_employee_id,
      'work_date', p_work_date,
      'hours', p_hours,
      'hourly_rate', v_calc->>'hourly_rate',
      'amount', v_calc->>'amount',
      'reason', trim(p_reason)
    )
  );

  return jsonb_build_object('success', true, 'record_id', v_id, 'amount', v_calc->>'amount');
end;
$$;
revoke execute on function log_overtime(uuid, date, numeric, text) from public, anon;
grant execute on function log_overtime(uuid, date, numeric, text) to authenticated;

-- ============================================================
-- DELETE OVERTIME (HR/admin only, audit-logged)
-- ============================================================
create or replace function delete_overtime(p_ot_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prev jsonb;
begin
  if auth_user_role() not in ('super_admin','hr_admin') then
    return jsonb_build_object('success', false, 'error', 'Only HR administrators can delete overtime entries');
  end if;

  select to_jsonb(ot) into v_prev
  from overtime_hours ot
  where ot.id = p_ot_id and ot.organization_id = auth_user_org();

  if not found then
    return jsonb_build_object('success', false, 'error', 'Overtime entry not found');
  end if;

  delete from overtime_hours where id = p_ot_id;

  perform write_audit_log('delete_overtime', 'overtime', p_ot_id, v_prev, null);

  return jsonb_build_object('success', true);
end;
$$;
revoke execute on function delete_overtime(uuid) from public, anon;
grant execute on function delete_overtime(uuid) to authenticated;
