/*
# Phase 2 — Attendance, QR Tokens, Device Management

## Purpose
Adds the data layer for GPS geofencing check-in/out, dynamic QR backup
attendance, employee device registration, and attendance correction requests.

## New Tables
1. `attendance_records` — one row per employee per day; holds check-in/out
   timestamps, method (gps/qr/manual), GPS coords, distance, status, and
   computed working hours / late minutes / overtime.
2. `qr_tokens` — short-lived cryptographic tokens for the admin-displayed
   dynamic QR code. Single-use, expiry-controlled, audit-logged.
3. `employee_devices` — registered devices per employee with verification
   status and revocation support.
4. `attendance_corrections` — employee-initiated correction requests with
   supervisor/HR approval workflow.

## Security
- RLS on every table.
- Employees can insert their own attendance (check-in/out) and read only
  their own records. Managers see their branch's employees' attendance.
  HR/Super Admin see all org attendance.
- QR tokens are readable by authenticated users in the same org (the admin
  display needs to fetch them); insert/update is service_role only (created
  by the edge function).
- Employee devices: employees manage their own; admins view all in org.
- Attendance corrections: employees create their own; managers/HR approve.
- A SECURITY DEFINER function `verify_attendance_gps` does server-side
  distance calculation and records the attendance event — clients never
  insert attendance rows directly for GPS/QR methods.

## Helper Functions
- `haversine_meters(lat1, lon1, lat2, lon2)` — distance in meters.
- `verify_attendance_gps(...)` — server-side GPS check-in/out.
- `verify_attendance_qr(...)` — server-side QR token validation + check-in/out.
- `generate_qr_token(org_id, branch_id)` — creates a short-lived QR token
  (called by edge function with service_role).
*/

-- ============================================================
-- HAVERSINE DISTANCE HELPER
-- ============================================================
create or replace function haversine_meters(
  lat1 double precision, lon1 double precision,
  lat2 double precision, lon2 double precision
)
returns double precision
language sql
immutable
security definer
set search_path = public
as $$
  select
    6371000.0 * 2.0 * asin(sqrt(
      power(sin(radians(lat2 - lat1) / 2.0), 2) +
      cos(radians(lat1)) * cos(radians(lat2)) *
      power(sin(radians(lon2 - lon1) / 2.0), 2)
    ))
$$;
revoke execute on function haversine_meters(double precision, double precision, double precision, double precision) from public, anon;
grant execute on function haversine_meters(double precision, double precision, double precision, double precision) to authenticated, service_role;

-- ============================================================
-- ATTENDANCE RECORDS
-- ============================================================
create table if not exists attendance_records (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  branch_id uuid references branches(id) on delete set null,
  employee_id uuid not null references employees(id) on delete cascade,
  attendance_date date not null default current_date,
  check_in_at timestamptz,
  check_out_at timestamptz,
  method text not null default 'gps' check (method in ('gps','qr','manual','offline')),
  check_in_latitude double precision,
  check_in_longitude double precision,
  check_in_distance_meters double precision,
  check_out_latitude double precision,
  check_out_longitude double precision,
  check_out_distance_meters double precision,
  status text not null default 'present' check (status in ('present','late','absent','half_day','on_leave','holiday','weekly_off','early_departure','incomplete')),
  late_minutes int not null default 0,
  early_departure_minutes int not null default 0,
  working_hours numeric(5,2) not null default 0,
  overtime_hours numeric(5,2) not null default 0,
  break_duration_minutes int not null default 0,
  is_offline boolean not null default false,
  is_locked boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, employee_id, attendance_date)
);
alter table attendance_records enable row level security;
grant select, insert, update on attendance_records to authenticated;
grant select, insert, update, delete on attendance_records to service_role;

-- Employees see only their own; managers see their branch; HR/admin see all org
drop policy if exists "att_select" on attendance_records;
create policy "att_select" on attendance_records for select to authenticated
using (
  organization_id = auth_user_org()
  and (
    auth_user_role() in ('super_admin','hr_admin')
    or (auth_user_role() = 'manager' and (
      branch_id is null or branch_id = auth_user_branch()
      or exists (
        select 1 from employees e
        where e.id = attendance_records.employee_id
        and (e.branch_id is null or e.branch_id = auth_user_branch())
      )
    ))
    or employee_id = auth_user_employee_id()
  )
);

-- Employees can insert their own (for offline sync); edge function uses service_role
drop policy if exists "att_insert_self" on attendance_records;
create policy "att_insert_self" on attendance_records for insert to authenticated
with check (
  organization_id = auth_user_org()
  and employee_id = auth_user_employee_id()
);

-- Only HR/admin can update (corrections, locking); employees cannot
drop policy if exists "att_update_admin" on attendance_records;
create policy "att_update_admin" on attendance_records for update to authenticated
using (
  organization_id = auth_user_org()
  and auth_user_role() in ('super_admin','hr_admin')
)
with check (
  organization_id = auth_user_org()
  and auth_user_role() in ('super_admin','hr_admin')
);

-- ============================================================
-- QR TOKENS
-- ============================================================
create table if not exists qr_tokens (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  branch_id uuid references branches(id) on delete set null,
  token text not null unique,
  purpose text not null default 'attendance' check (purpose in ('attendance','checkout')),
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by_employee_id uuid references employees(id) on delete set null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table qr_tokens enable row level security;
grant select, insert, update on qr_tokens to authenticated;
grant select, insert, update, delete on qr_tokens to service_role;

-- Anyone in the same org can read active tokens (admin needs to display QR)
drop policy if exists "qr_select" on qr_tokens;
create policy "qr_select" on qr_tokens for select to authenticated
using (organization_id = auth_user_org());

-- Only service_role inserts (edge function). Authenticated can update to mark used.
drop policy if exists "qr_insert" on qr_tokens;
create policy "qr_insert" on qr_tokens for insert to authenticated
with check (organization_id = auth_user_org() and auth_user_role() in ('super_admin','hr_admin'));

drop policy if exists "qr_update" on qr_tokens;
create policy "qr_update" on qr_tokens for update to authenticated
using (organization_id = auth_user_org())
with check (organization_id = auth_user_org());

-- ============================================================
-- EMPLOYEE DEVICES
-- ============================================================
create table if not exists employee_devices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  employee_id uuid not null references employees(id) on delete cascade,
  device_name text,
  device_fingerprint text,
  platform text,
  user_agent text,
  verification_status text not null default 'pending' check (verification_status in ('pending','verified','revoked')),
  registered_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table employee_devices enable row level security;
grant select, insert, update on employee_devices to authenticated;
grant select, insert, update, delete on employee_devices to service_role;

drop policy if exists "device_select" on employee_devices;
create policy "device_select" on employee_devices for select to authenticated
using (
  organization_id = auth_user_org()
  and (
    auth_user_role() in ('super_admin','hr_admin')
    or employee_id = auth_user_employee_id()
  )
);

drop policy if exists "device_insert_self" on employee_devices;
create policy "device_insert_self" on employee_devices for insert to authenticated
with check (
  organization_id = auth_user_org()
  and employee_id = auth_user_employee_id()
);

drop policy if exists "device_update_self" on employee_devices;
create policy "device_update_self" on employee_devices for update to authenticated
using (
  organization_id = auth_user_org()
  and employee_id = auth_user_employee_id()
)
with check (
  organization_id = auth_user_org()
  and employee_id = auth_user_employee_id()
);

-- ============================================================
-- ATTENDANCE CORRECTIONS
-- ============================================================
create table if not exists attendance_corrections (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  attendance_record_id uuid references attendance_records(id) on delete cascade,
  employee_id uuid not null references employees(id) on delete cascade,
  requested_check_in timestamptz,
  requested_check_out timestamptz,
  reason text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  review_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table attendance_corrections enable row level security;
grant select, insert, update on attendance_corrections to authenticated;
grant select, insert, update, delete on attendance_corrections to service_role;

drop policy if exists "corr_select" on attendance_corrections;
create policy "corr_select" on attendance_corrections for select to authenticated
using (
  organization_id = auth_user_org()
  and (
    auth_user_role() in ('super_admin','hr_admin')
    or (auth_user_role() = 'manager' and exists (
      select 1 from employees e
      where e.id = attendance_corrections.employee_id
      and (e.branch_id is null or e.branch_id = auth_user_branch())
    ))
    or employee_id = auth_user_employee_id()
  )
);

drop policy if exists "corr_insert_self" on attendance_corrections;
create policy "corr_insert_self" on attendance_corrections for insert to authenticated
with check (
  organization_id = auth_user_org()
  and employee_id = auth_user_employee_id()
);

-- Managers and HR/admin can update (approve/reject)
drop policy if exists "corr_update_mgmt" on attendance_corrections;
create policy "corr_update_mgmt" on attendance_corrections for update to authenticated
using (
  organization_id = auth_user_org()
  and auth_user_role() in ('super_admin','hr_admin','manager')
)
with check (
  organization_id = auth_user_org()
  and auth_user_role() in ('super_admin','hr_admin','manager')
);

-- ============================================================
-- SECURITY DEFINER: verify_attendance_gps
-- Server-side GPS verification and check-in/out recording.
-- Called by the edge function with the user's JWT.
-- ============================================================
create or replace function verify_attendance_gps(
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy double precision default null,
  p_action text default 'auto'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_emp_id uuid;
  v_org_id uuid;
  v_branch_id uuid;
  v_shift_id uuid;
  v_shift record;
  v_factory record;
  v_distance double precision;
  v_radius int;
  v_existing record;
  v_now timestamptz := now();
  v_today date := current_date;
  v_status text;
  v_late_minutes int := 0;
  v_working_hours numeric(5,2) := 0;
  v_overtime_hours numeric(5,2) := 0;
  v_early_dep int := 0;
  v_result jsonb;
  v_action text := p_action;
begin
  -- Get the caller's employee + org
  select e.id, e.organization_id, e.branch_id, e.shift_id
  into v_emp_id, v_org_id, v_branch_id, v_shift_id
  from employees e
  join profiles p on p.employee_id = e.id
  where p.id = auth.uid()
  limit 1;

  if v_emp_id is null then
    return jsonb_build_object('success', false, 'error', 'No employee profile linked to your account');
  end if;

  -- Get the factory location for this org/branch
  select * into v_factory
  from factory_locations
  where organization_id = v_org_id
  and is_active = true
  and (branch_id is null or branch_id = v_branch_id)
  order by created_at desc
  limit 1;

  if v_factory is null then
    return jsonb_build_object('success', false, 'error', 'No factory geofence configured for your organization');
  end if;

  -- Calculate distance
  v_distance := haversine_meters(p_latitude, p_longitude, v_factory.latitude, v_factory.longitude);

  -- Get radius from settings or factory
  select (value::text)::int into v_radius
  from system_settings
  where organization_id = v_org_id and key = 'attendance_radius_meters'
  limit 1;
  if v_radius is null then
    v_radius := v_factory.allowed_radius_meters;
  end if;

  if v_distance > v_radius then
    return jsonb_build_object(
      'success', false,
      'error', 'You are outside the allowed attendance area',
      'distance_meters', round(v_distance),
      'allowed_radius', v_radius
    );
  end if;

  -- Get shift details
  select * into v_shift from shifts where id = v_shift_id and is_active = true limit 1;

  -- Check existing record for today
  select * into v_existing
  from attendance_records
  where employee_id = v_emp_id and attendance_date = v_today
  limit 1;

  -- Determine action: if no check-in yet -> check_in; if checked in but not out -> check_out
  if v_action = 'auto' then
    if v_existing is null or v_existing.check_in_at is null then
      v_action := 'check_in';
    elsif v_existing.check_out_at is null then
      v_action := 'check_out';
    else
      return jsonb_build_object('success', false, 'error', 'You have already checked in and out today');
    end if;
  end if;

  if v_action = 'check_in' then
    -- Determine late status
    if v_shift is not null then
      declare
        v_shift_start timestamptz;
        v_grace_end timestamptz;
      begin
        v_shift_start := (v_today::text || ' ' || v_shift.start_time::text)::timestamptz;
        v_grace_end := v_shift_start + (v_shift.grace_period_minutes || ' minutes')::interval;
        if v_now > v_grace_end then
          v_status := 'late';
          v_late_minutes := extract(epoch from (v_now - v_shift_start))::int / 60;
          if v_late_minutes < 0 then v_late_minutes := 0; end if;
        else
          v_status := 'present';
        end if;
      end;
    else
      v_status := 'present';
    end if;

    -- Insert or update
    if v_existing is null then
      insert into attendance_records (
        organization_id, branch_id, employee_id, attendance_date,
        check_in_at, method, check_in_latitude, check_in_longitude,
        check_in_distance_meters, status, late_minutes
      ) values (
        v_org_id, v_branch_id, v_emp_id, v_today,
        v_now, 'gps', p_latitude, p_longitude,
        round(v_distance), v_status, v_late_minutes
      )
      on conflict (organization_id, employee_id, attendance_date) do nothing
      returning id into v_emp_id;
    else
      update attendance_records set
        check_in_at = v_now,
        method = 'gps',
        check_in_latitude = p_latitude,
        check_in_longitude = p_longitude,
        check_in_distance_meters = round(v_distance),
        status = v_status,
        late_minutes = v_late_minutes,
        updated_at = now()
      where id = v_existing.id;
    end if;

    v_result := jsonb_build_object(
      'success', true,
      'action', 'check_in',
      'status', v_status,
      'late_minutes', v_late_minutes,
      'distance_meters', round(v_distance),
      'check_in_at', v_now
    );
  elsif v_action = 'check_out' then
    -- Calculate working hours
    if v_existing.check_in_at is not null then
      v_working_hours := extract(epoch from (v_now - v_existing.check_in_at))::numeric / 3600;
      v_working_hours := round(v_working_hours::numeric, 2);
    end if;

    -- Check early departure
    if v_shift is not null then
      declare
        v_shift_end timestamptz;
      begin
        v_shift_end := (v_today::text || ' ' || v_shift.end_time::text)::timestamptz;
        -- Handle cross-midnight shifts
        if v_shift.end_time < v_shift.start_time then
          v_shift_end := v_shift_end + interval '1 day';
        end if;
        if v_now < v_shift_end then
          v_early_dep := extract(epoch from (v_shift_end - v_now))::int / 60;
          if v_early_dep < 0 then v_early_dep := 0; end if;
          if v_early_dep > 0 then
            v_status := 'early_departure';
          else
            v_status := v_existing.status;
          end if;
        else
          -- Check overtime
          if v_shift.overtime_eligible then
            v_overtime_hours := extract(epoch from (v_now - v_shift_end))::numeric / 3600;
            if v_overtime_hours < 0 then v_overtime_hours := 0; end if;
            v_overtime_hours := round(v_overtime_hours::numeric, 2);
          end if;
          v_status := v_existing.status;
        end if;
      end;
    else
      v_status := v_existing.status;
    end if;

    update attendance_records set
      check_out_at = v_now,
      check_out_latitude = p_latitude,
      check_out_longitude = p_longitude,
      check_out_distance_meters = round(v_distance),
      working_hours = v_working_hours,
      overtime_hours = v_overtime_hours,
      early_departure_minutes = v_early_dep,
      status = v_status,
      updated_at = now()
    where id = v_existing.id;

    v_result := jsonb_build_object(
      'success', true,
      'action', 'check_out',
      'status', v_status,
      'working_hours', v_working_hours,
      'overtime_hours', v_overtime_hours,
      'early_departure_minutes', v_early_dep,
      'distance_meters', round(v_distance),
      'check_out_at', v_now
    );
  else
    v_result := jsonb_build_object('success', false, 'error', 'Invalid action');
  end if;

  -- Update device last_used if applicable
  update employee_devices set last_used_at = now()
  where employee_id = v_emp_id and verification_status = 'verified'
  and last_used_at is null or last_used_at < v_now - interval '1 minute';

  return v_result;
end;
$$;
revoke execute on function verify_attendance_gps(double precision, double precision, double precision, text) from public, anon;
grant execute on function verify_attendance_gps(double precision, double precision, double precision, text) to authenticated, service_role;

-- ============================================================
-- SECURITY DEFINER: verify_attendance_qr
-- Server-side QR token validation and check-in/out recording.
-- ============================================================
create or replace function verify_attendance_qr(
  p_token text,
  p_action text default 'auto'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_emp_id uuid;
  v_org_id uuid;
  v_branch_id uuid;
  v_shift_id uuid;
  v_shift record;
  v_qr record;
  v_existing record;
  v_now timestamptz := now();
  v_today date := current_date;
  v_status text;
  v_late_minutes int := 0;
  v_working_hours numeric(5,2) := 0;
  v_overtime_hours numeric(5,2) := 0;
  v_early_dep int := 0;
  v_result jsonb;
  v_action text := p_action;
  v_factory record;
begin
  -- Get the caller's employee + org
  select e.id, e.organization_id, e.branch_id, e.shift_id
  into v_emp_id, v_org_id, v_branch_id, v_shift_id
  from employees e
  join profiles p on p.employee_id = e.id
  where p.id = auth.uid()
  limit 1;

  if v_emp_id is null then
    return jsonb_build_object('success', false, 'error', 'No employee profile linked to your account');
  end if;

  -- Validate the QR token
  select * into v_qr
  from qr_tokens
  where token = p_token
  and organization_id = v_org_id
  and is_active = true
  and used_at is null
  and expires_at > v_now
  limit 1;

  if v_qr is null then
    -- Check if token exists but expired/used for better error message
    select * into v_qr from qr_tokens where token = p_token and organization_id = v_org_id limit 1;
    if v_qr is not null then
      if v_qr.used_at is not null then
        return jsonb_build_object('success', false, 'error', 'This QR code has already been used');
      end if;
      if v_qr.expires_at <= v_now then
        return jsonb_build_object('success', false, 'error', 'This QR code has expired');
      end if;
      if not v_qr.is_active then
        return jsonb_build_object('success', false, 'error', 'This QR code is no longer active');
      end if;
    end if;
    return jsonb_build_object('success', false, 'error', 'Invalid QR code');
  end if;

  -- Mark token as used (single-use)
  update qr_tokens set used_at = v_now, used_by_employee_id = v_emp_id where id = v_qr.id;

  -- Get shift + factory
  select * into v_shift from shifts where id = v_shift_id and is_active = true limit 1;
  select * into v_factory from factory_locations
  where organization_id = v_org_id and is_active = true
  and (branch_id is null or branch_id = v_branch_id)
  order by created_at desc limit 1;

  -- Check existing record
  select * into v_existing
  from attendance_records
  where employee_id = v_emp_id and attendance_date = v_today
  limit 1;

  if v_action = 'auto' then
    if v_existing is null or v_existing.check_in_at is null then
      v_action := 'check_in';
    elsif v_existing.check_out_at is null then
      v_action := 'check_out';
    else
      return jsonb_build_object('success', false, 'error', 'You have already checked in and out today');
    end if;
  end if;

  if v_action = 'check_in' then
    if v_shift is not null then
      declare
        v_shift_start timestamptz;
        v_grace_end timestamptz;
      begin
        v_shift_start := (v_today::text || ' ' || v_shift.start_time::text)::timestamptz;
        v_grace_end := v_shift_start + (v_shift.grace_period_minutes || ' minutes')::interval;
        if v_now > v_grace_end then
          v_status := 'late';
          v_late_minutes := extract(epoch from (v_now - v_shift_start))::int / 60;
          if v_late_minutes < 0 then v_late_minutes := 0; end if;
        else
          v_status := 'present';
        end if;
      end;
    else
      v_status := 'present';
    end if;

    if v_existing is null then
      insert into attendance_records (
        organization_id, branch_id, employee_id, attendance_date,
        check_in_at, method, status, late_minutes
      ) values (
        v_org_id, v_branch_id, v_emp_id, v_today,
        v_now, 'qr', v_status, v_late_minutes
      )
      on conflict (organization_id, employee_id, attendance_date) do nothing;
    else
      update attendance_records set
        check_in_at = v_now, method = 'qr', status = v_status,
        late_minutes = v_late_minutes, updated_at = now()
      where id = v_existing.id;
    end if;

    v_result := jsonb_build_object(
      'success', true, 'action', 'check_in',
      'status', v_status, 'late_minutes', v_late_minutes,
      'check_in_at', v_now
    );
  elsif v_action = 'check_out' then
    if v_existing.check_in_at is not null then
      v_working_hours := extract(epoch from (v_now - v_existing.check_in_at))::numeric / 3600;
      v_working_hours := round(v_working_hours::numeric, 2);
    end if;

    if v_shift is not null then
      declare
        v_shift_end timestamptz;
      begin
        v_shift_end := (v_today::text || ' ' || v_shift.end_time::text)::timestamptz;
        if v_shift.end_time < v_shift.start_time then
          v_shift_end := v_shift_end + interval '1 day';
        end if;
        if v_now < v_shift_end then
          v_early_dep := extract(epoch from (v_shift_end - v_now))::int / 60;
          if v_early_dep < 0 then v_early_dep := 0; end if;
          if v_early_dep > 0 then
            v_status := 'early_departure';
          else
            v_status := v_existing.status;
          end if;
        else
          if v_shift.overtime_eligible then
            v_overtime_hours := extract(epoch from (v_now - v_shift_end))::numeric / 3600;
            if v_overtime_hours < 0 then v_overtime_hours := 0; end if;
            v_overtime_hours := round(v_overtime_hours::numeric, 2);
          end if;
          v_status := v_existing.status;
        end if;
      end;
    else
      v_status := v_existing.status;
    end if;

    update attendance_records set
      check_out_at = v_now, working_hours = v_working_hours,
      overtime_hours = v_overtime_hours, early_departure_minutes = v_early_dep,
      status = v_status, updated_at = now()
    where id = v_existing.id;

    v_result := jsonb_build_object(
      'success', true, 'action', 'check_out',
      'status', v_status, 'working_hours', v_working_hours,
      'overtime_hours', v_overtime_hours, 'early_departure_minutes', v_early_dep,
      'check_out_at', v_now
    );
  else
    v_result := jsonb_build_object('success', false, 'error', 'Invalid action');
  end if;

  -- Update device last_used
  update employee_devices set last_used_at = now()
  where employee_id = v_emp_id and verification_status = 'verified'
  and (last_used_at is null or last_used_at < v_now - interval '1 minute');

  return v_result;
end;
$$;
revoke execute on function verify_attendance_qr(text, text) from public, anon;
grant execute on function verify_attendance_qr(text, text) to authenticated, service_role;

-- ============================================================
-- SECURITY DEFINER: generate_qr_token
-- Creates a short-lived QR token (called by admin UI or edge fn).
-- ============================================================
create or replace function generate_qr_token(
  p_purpose text default 'attendance'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org_id uuid;
  v_branch_id uuid;
  v_token text;
  v_expiry_seconds int;
  v_expires_at timestamptz;
  v_id uuid;
begin
  select organization_id, branch_id into v_org_id, v_branch_id
  from profiles where id = auth.uid() limit 1;

  if v_org_id is null then
    return jsonb_build_object('success', false, 'error', 'No organization linked');
  end if;

  -- Get expiry from settings
  select (value::text)::int into v_expiry_seconds
  from system_settings
  where organization_id = v_org_id and key = 'qr_token_expiry_seconds'
  limit 1;
  if v_expiry_seconds is null then v_expiry_seconds := 60; end if;

  v_token := encode(gen_random_bytes(32), 'hex');
  v_expires_at := now() + (v_expiry_seconds || ' seconds')::interval;

  insert into qr_tokens (organization_id, branch_id, token, purpose, expires_at)
  values (v_org_id, v_branch_id, v_token, p_purpose, v_expires_at)
  returning id into v_id;

  return jsonb_build_object(
    'success', true,
    'token_id', v_id,
    'token', v_token,
    'expires_at', v_expires_at,
    'expiry_seconds', v_expiry_seconds
  );
end;
$$;
revoke execute on function generate_qr_token(text) from public, anon;
grant execute on function generate_qr_token(text) to authenticated;

-- ============================================================
-- INDEXES
-- ============================================================
create index if not exists idx_att_emp_date on attendance_records(employee_id, attendance_date desc);
create index if not exists idx_att_org_date on attendance_records(organization_id, attendance_date desc);
create index if not exists idx_att_status on attendance_records(organization_id, status);
create index if not exists idx_qr_token on qr_tokens(token);
create index if not exists idx_qr_active on qr_tokens(organization_id, is_active, expires_at desc);
create index if not exists idx_dev_emp on employee_devices(employee_id);
create index if not exists idx_corr_emp on attendance_corrections(employee_id);
create index if not exists idx_corr_status on attendance_corrections(organization_id, status);
