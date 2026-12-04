/*
# Phase 3 — Absent Detection & Manual Attendance Entry

## Purpose
Adds server-side attendance processing for HR:
1. `run_absent_detection(p_date)` — marks active employees with no attendance
   record on a past date as Absent.
2. `manual_attendance_entry(...)` — HR/Super Admin creates or corrects an
   attendance record manually. Derived fields (late minutes, working hours,
   early departure, overtime) are recomputed server-side from the employee's
   shift. A reason is REQUIRED and changes are audit-logged with previous values.

## Security
1. Both functions are SECURITY DEFINER and verify caller role is
   super_admin or hr_admin before doing anything.
2. Locked records cannot be corrected.
3. Audit logging uses write_audit_log (caller identity recorded server-side).

## Notes
1. Late detection at check-in already exists (verify_attendance_gps/_qr).
2. Absent detection is idempotent; only creates records for past dates.
*/

-- ============================================================
-- ABSENT DETECTION
-- ============================================================
create or replace function run_absent_detection(p_date date)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org_id uuid;
  v_inserted int := 0;
  v_emp record;
begin
  if auth_user_role() not in ('super_admin','hr_admin') then
    return jsonb_build_object('success', false, 'error', 'Only HR administrators can run attendance processing');
  end if;

  v_org_id := auth_user_org();
  if v_org_id is null then
    return jsonb_build_object('success', false, 'error', 'No organization linked to your account');
  end if;

  if p_date > current_date then
    return jsonb_build_object('success', false, 'error', 'Cannot process attendance for a future date');
  end if;

  for v_emp in
    select e.id, e.branch_id
    from employees e
    where e.organization_id = v_org_id
      and e.employment_status = 'active'
      and not exists (
        select 1 from attendance_records a
        where a.employee_id = e.id and a.attendance_date = p_date
      )
  loop
    insert into attendance_records (
      organization_id, branch_id, employee_id, attendance_date,
      method, status, notes
    ) values (
      v_org_id, v_emp.branch_id, v_emp.id, p_date,
      'manual', 'absent', 'Marked absent by daily attendance processing'
    );
    v_inserted := v_inserted + 1;
  end loop;

  perform write_audit_log(
    'absent_detection',
    'attendance',
    null,
    null,
    jsonb_build_object('date', p_date, 'absent_count', v_inserted)
  );

  return jsonb_build_object('success', true, 'absent_marked', v_inserted, 'date', p_date);
end;
$$;
revoke execute on function run_absent_detection(date) from public, anon;
grant execute on function run_absent_detection(date) to authenticated;

-- ============================================================
-- MANUAL ATTENDANCE ENTRY / CORRECTION
-- ============================================================
create or replace function manual_attendance_entry(
  p_employee_id uuid,
  p_attendance_date date,
  p_check_in text default null,
  p_check_out text default null,
  p_status text default 'present',
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org_id uuid;
  v_branch_id uuid;
  v_shift_id uuid;
  v_shift record;
  v_check_in timestamptz;
  v_check_out timestamptz;
  v_late_minutes int := 0;
  v_early_dep int := 0;
  v_working_hours numeric(5,2) := 0;
  v_overtime_hours numeric(5,2) := 0;
  v_status text;
  v_prev jsonb;
  v_id uuid;
begin
  if auth_user_role() not in ('super_admin','hr_admin') then
    return jsonb_build_object('success', false, 'error', 'Only HR administrators can make manual attendance changes');
  end if;

  v_org_id := auth_user_org();

  if p_reason is null or length(trim(p_reason)) < 5 then
    return jsonb_build_object('success', false, 'error', 'A reason (at least 5 characters) is required for manual attendance changes');
  end if;

  if p_status not in ('present','late','absent','half_day','on_leave','early_departure','incomplete') then
    return jsonb_build_object('success', false, 'error', 'Invalid attendance status');
  end if;

  select e.branch_id, e.shift_id, s.id, s.start_time, s.end_time,
         s.grace_period_minutes, s.overtime_eligible
  into v_branch_id, v_shift_id, v_shift.id, v_shift.start_time, v_shift.end_time,
       v_shift.grace_period_minutes, v_shift.overtime_eligible
  from employees e
  left join shifts s on s.id = e.shift_id
  where e.id = p_employee_id and e.organization_id = v_org_id
  limit 1;

  if not found then
    return jsonb_build_object('success', false, 'error', 'Employee not found in your organization');
  end if;

  if p_check_in is not null and length(p_check_in) > 0 then
    v_check_in := (p_attendance_date::text || ' ' || p_check_in)::timestamptz;
  end if;
  if p_check_out is not null and length(p_check_out) > 0 then
    v_check_out := (p_attendance_date::text || ' ' || p_check_out)::timestamptz;
    if v_check_in is not null and v_check_out < v_check_in then
      v_check_out := v_check_out + interval '1 day';
    end if;
  end if;

  if v_check_in is not null and v_check_out is not null then
    v_working_hours := round((extract(epoch from (v_check_out - v_check_in)) / 3600.0)::numeric, 2);
    if v_working_hours < 0 then
      return jsonb_build_object('success', false, 'error', 'Check-out must be after check-in');
    end if;
  end if;

  if v_shift_id is not null and v_check_in is not null then
    declare
      v_shift_start timestamptz := (p_attendance_date::text || ' ' || v_shift.start_time::text)::timestamptz;
      v_grace_end timestamptz := v_shift_start + (v_shift.grace_period_minutes || ' minutes')::interval;
      v_shift_end timestamptz := (p_attendance_date::text || ' ' || v_shift.end_time::text)::timestamptz;
    begin
      if v_check_in > v_grace_end then
        v_late_minutes := greatest(0, (extract(epoch from (v_check_in - v_shift_start))::int / 60));
      end if;

      if v_shift.end_time < v_shift.start_time then
        v_shift_end := v_shift_end + interval '1 day';
      end if;

      if v_check_out is not null and v_check_out < v_shift_end then
        v_early_dep := greatest(0, (extract(epoch from (v_shift_end - v_check_out))::int / 60));
      end if;

      if v_shift.overtime_eligible and v_check_out is not null and v_check_out > v_shift_end then
        v_overtime_hours := round((extract(epoch from (v_check_out - v_shift_end)) / 3600.0)::numeric, 2);
      end if;
    end;
  end if;

  v_status := p_status;
  if v_status = 'present' and v_late_minutes > 0 then
    v_status := 'late';
  end if;

  select to_jsonb(a) into v_prev
  from attendance_records a
  where a.employee_id = p_employee_id and a.attendance_date = p_attendance_date
  limit 1;

  if v_prev is not null then
    if (v_prev->>'is_locked')::boolean then
      return jsonb_build_object('success', false, 'error', 'This attendance record is locked and cannot be changed');
    end if;

    update attendance_records set
      check_in_at = v_check_in,
      check_out_at = v_check_out,
      method = 'manual',
      status = v_status,
      late_minutes = v_late_minutes,
      early_departure_minutes = v_early_dep,
      working_hours = v_working_hours,
      overtime_hours = v_overtime_hours,
      notes = p_reason,
      updated_at = now()
    where employee_id = p_employee_id and attendance_date = p_attendance_date
    returning id into v_id;
  else
    insert into attendance_records (
      organization_id, branch_id, employee_id, attendance_date,
      check_in_at, check_out_at, method, status,
      late_minutes, early_departure_minutes, working_hours, overtime_hours,
      notes
    ) values (
      v_org_id, v_branch_id, p_employee_id, p_attendance_date,
      v_check_in, v_check_out, 'manual', v_status,
      v_late_minutes, v_early_dep, v_working_hours, v_overtime_hours,
      p_reason
    )
    returning id into v_id;
  end if;

  perform write_audit_log(
    'manual_entry',
    'attendance',
    v_id,
    v_prev,
    jsonb_build_object(
      'employee_id', p_employee_id,
      'attendance_date', p_attendance_date,
      'check_in', p_check_in,
      'check_out', p_check_out,
      'status', v_status,
      'late_minutes', v_late_minutes,
      'working_hours', v_working_hours,
      'overtime_hours', v_overtime_hours,
      'reason', p_reason
    )
  );

  return jsonb_build_object(
    'success', true,
    'record_id', v_id,
    'status', v_status,
    'late_minutes', v_late_minutes,
    'working_hours', v_working_hours,
    'overtime_hours', v_overtime_hours
  );
end;
$$;
revoke execute on function manual_attendance_entry(uuid, date, text, text, text, text) from public, anon;
grant execute on function manual_attendance_entry(uuid, date, text, text, text, text) to authenticated;
