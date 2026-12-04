/*
# Core HR & Payroll Schema — Phase 1

## Purpose
Foundation schema for a garment-factory HR & Payroll Management system.

## Ordering
Tables first (no policies), then scalar helper functions, then RLS policies,
then write_audit_log + signup trigger, then seed data.

## New Tables
organizations, branches, departments, designations, shifts,
factory_locations, profiles, employees, system_settings, audit_logs.

## Security
- RLS on every table.
- Scalar SECURITY DEFINER helpers: auth_user_role(), auth_user_org(),
  auth_user_branch(), auth_user_employee_id() — safe in policy expressions.
- Org-scoped access; managers narrow to their branch; employees see own.
- Audit logs read-only to super_admin/hr_admin.

## Seed Data
1 Org, 1 Branch, 3 Depts, 4 Designations, 2 Shifts, 1 Factory geofence,
15 employees, default settings. Auth accounts created by edge fn.
*/

create extension if not exists "pgcrypto";

-- ============================================================
-- TABLES
-- ============================================================
create table if not exists organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  legal_name text,
  address text,
  phone text,
  email text,
  logo_url text,
  currency text not null default 'LKR',
  timezone text not null default 'Asia/Colombo',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists branches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  name text not null,
  address text,
  phone text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists departments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  branch_id uuid references branches(id) on delete set null,
  name text not null,
  code text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists designations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  name text not null,
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists shifts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  name text not null,
  start_time time not null,
  end_time time not null,
  break_start time,
  break_end time,
  grace_period_minutes int not null default 15,
  weekly_working_days int not null default 6,
  overtime_eligible boolean not null default true,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists factory_locations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  branch_id uuid references branches(id) on delete set null,
  name text not null,
  latitude double precision not null,
  longitude double precision not null,
  allowed_radius_meters int not null default 100,
  address text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists employees (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  branch_id uuid references branches(id) on delete set null,
  department_id uuid references departments(id) on delete set null,
  designation_id uuid references designations(id) on delete set null,
  shift_id uuid references shifts(id) on delete set null,
  employee_code text not null,
  full_name text not null,
  profile_photo_url text,
  nic_number text,
  date_of_birth date,
  gender text check (gender in ('male','female','other')),
  phone text,
  address text,
  emergency_contact text,
  date_of_joining date not null default current_date,
  employment_type text not null default 'permanent' check (employment_type in ('permanent','contract','probation','intern')),
  basic_salary numeric(12,2) not null default 0,
  epf_number text,
  etf_number text,
  bank_name text,
  bank_account_number text,
  employment_status text not null default 'active' check (employment_status in ('active','inactive','terminated','resigned')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, employee_code)
);

create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  organization_id uuid references organizations(id) on delete cascade,
  branch_id uuid references branches(id) on delete set null,
  employee_id uuid references employees(id) on delete set null,
  email text not null,
  full_name text not null,
  role text not null default 'employee' check (role in ('super_admin','hr_admin','manager','employee')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists system_settings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  key text not null,
  value jsonb not null default '{}'::jsonb,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, key)
);

create table if not exists audit_logs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references organizations(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  action text not null,
  record_type text not null,
  record_id uuid,
  previous_values jsonb,
  new_values jsonb,
  ip_address text,
  created_at timestamptz not null default now()
);

-- ============================================================
-- SCALAR HELPER FUNCTIONS (safe in policy expressions)
-- ============================================================
create or replace function auth_user_role()
returns text
language sql stable security definer set search_path = public
as $$ select role from profiles where id = auth.uid() limit 1 $$;
revoke execute on function auth_user_role() from public, anon;
grant execute on function auth_user_role() to authenticated;

create or replace function auth_user_org()
returns uuid
language sql stable security definer set search_path = public
as $$ select organization_id from profiles where id = auth.uid() limit 1 $$;
revoke execute on function auth_user_org() from public, anon;
grant execute on function auth_user_org() to authenticated;

create or replace function auth_user_branch()
returns uuid
language sql stable security definer set search_path = public
as $$ select branch_id from profiles where id = auth.uid() limit 1 $$;
revoke execute on function auth_user_branch() from public, anon;
grant execute on function auth_user_branch() to authenticated;

create or replace function auth_user_employee_id()
returns uuid
language sql stable security definer set search_path = public
as $$ select employee_id from profiles where id = auth.uid() limit 1 $$;
revoke execute on function auth_user_employee_id() from public, anon;
grant execute on function auth_user_employee_id() to authenticated;

-- ============================================================
-- RLS + GRANTS + POLICIES
-- ============================================================
alter table organizations enable row level security;
grant select, insert, update on organizations to authenticated;
grant select, insert, update, delete on organizations to service_role;
drop policy if exists "org_select_own" on organizations;
create policy "org_select_own" on organizations for select to authenticated
using (id = auth_user_org());
drop policy if exists "org_insert_super" on organizations;
create policy "org_insert_super" on organizations for insert to authenticated
with check (auth_user_role() = 'super_admin');
drop policy if exists "org_update_super_hr" on organizations;
create policy "org_update_super_hr" on organizations for update to authenticated
using (id = auth_user_org() and auth_user_role() in ('super_admin','hr_admin'))
with check (id = auth_user_org() and auth_user_role() in ('super_admin','hr_admin'));

alter table branches enable row level security;
grant select, insert, update on branches to authenticated;
grant select, insert, update, delete on branches to service_role;
drop policy if exists "branch_select" on branches;
create policy "branch_select" on branches for select to authenticated
using (organization_id = auth_user_org());
drop policy if exists "branch_insert" on branches;
create policy "branch_insert" on branches for insert to authenticated
with check (organization_id = auth_user_org() and auth_user_role() in ('super_admin','hr_admin'));
drop policy if exists "branch_update" on branches;
create policy "branch_update" on branches for update to authenticated
using (organization_id = auth_user_org() and auth_user_role() in ('super_admin','hr_admin'))
with check (organization_id = auth_user_org() and auth_user_role() in ('super_admin','hr_admin'));

alter table departments enable row level security;
grant select, insert, update on departments to authenticated;
grant select, insert, update, delete on departments to service_role;
drop policy if exists "dept_select" on departments;
create policy "dept_select" on departments for select to authenticated
using (organization_id = auth_user_org());
drop policy if exists "dept_insert" on departments;
create policy "dept_insert" on departments for insert to authenticated
with check (organization_id = auth_user_org() and auth_user_role() in ('super_admin','hr_admin'));
drop policy if exists "dept_update" on departments;
create policy "dept_update" on departments for update to authenticated
using (organization_id = auth_user_org() and auth_user_role() in ('super_admin','hr_admin'))
with check (organization_id = auth_user_org() and auth_user_role() in ('super_admin','hr_admin'));

alter table designations enable row level security;
grant select, insert, update on designations to authenticated;
grant select, insert, update, delete on designations to service_role;
drop policy if exists "desig_select" on designations;
create policy "desig_select" on designations for select to authenticated
using (organization_id = auth_user_org());
drop policy if exists "desig_insert" on designations;
create policy "desig_insert" on designations for insert to authenticated
with check (organization_id = auth_user_org() and auth_user_role() in ('super_admin','hr_admin'));
drop policy if exists "desig_update" on designations;
create policy "desig_update" on designations for update to authenticated
using (organization_id = auth_user_org() and auth_user_role() in ('super_admin','hr_admin'))
with check (organization_id = auth_user_org() and auth_user_role() in ('super_admin','hr_admin'));

alter table shifts enable row level security;
grant select, insert, update on shifts to authenticated;
grant select, insert, update, delete on shifts to service_role;
drop policy if exists "shift_select" on shifts;
create policy "shift_select" on shifts for select to authenticated
using (organization_id = auth_user_org());
drop policy if exists "shift_insert" on shifts;
create policy "shift_insert" on shifts for insert to authenticated
with check (organization_id = auth_user_org() and auth_user_role() in ('super_admin','hr_admin'));
drop policy if exists "shift_update" on shifts;
create policy "shift_update" on shifts for update to authenticated
using (organization_id = auth_user_org() and auth_user_role() in ('super_admin','hr_admin'))
with check (organization_id = auth_user_org() and auth_user_role() in ('super_admin','hr_admin'));

alter table factory_locations enable row level security;
grant select, insert, update on factory_locations to authenticated;
grant select, insert, update, delete on factory_locations to service_role;
drop policy if exists "factory_select" on factory_locations;
create policy "factory_select" on factory_locations for select to authenticated
using (organization_id = auth_user_org());
drop policy if exists "factory_insert" on factory_locations;
create policy "factory_insert" on factory_locations for insert to authenticated
with check (organization_id = auth_user_org() and auth_user_role() in ('super_admin','hr_admin'));
drop policy if exists "factory_update" on factory_locations;
create policy "factory_update" on factory_locations for update to authenticated
using (organization_id = auth_user_org() and auth_user_role() in ('super_admin','hr_admin'))
with check (organization_id = auth_user_org() and auth_user_role() in ('super_admin','hr_admin'));

alter table profiles enable row level security;
grant select, insert, update on profiles to authenticated;
grant select, insert, update, delete on profiles to service_role;
drop policy if exists "profile_select" on profiles;
create policy "profile_select" on profiles for select to authenticated
using (id = auth.uid() or organization_id = auth_user_org());
drop policy if exists "profile_insert_self" on profiles;
create policy "profile_insert_self" on profiles for insert to authenticated
with check (id = auth.uid());
drop policy if exists "profile_update_self" on profiles;
create policy "profile_update_self" on profiles for update to authenticated
using (id = auth.uid()) with check (id = auth.uid());

alter table employees enable row level security;
grant select, insert, update on employees to authenticated;
grant select, insert, update, delete on employees to service_role;
drop policy if exists "emp_select" on employees;
create policy "emp_select" on employees for select to authenticated
using (
  organization_id = auth_user_org()
  and (
    auth_user_role() in ('super_admin','hr_admin')
    or (auth_user_role() = 'manager' and (branch_id is null or branch_id = auth_user_branch()))
    or id = auth_user_employee_id()
  )
);
drop policy if exists "emp_insert" on employees;
create policy "emp_insert" on employees for insert to authenticated
with check (organization_id = auth_user_org() and auth_user_role() in ('super_admin','hr_admin'));
drop policy if exists "emp_update" on employees;
create policy "emp_update" on employees for update to authenticated
using (organization_id = auth_user_org() and auth_user_role() in ('super_admin','hr_admin'))
with check (organization_id = auth_user_org() and auth_user_role() in ('super_admin','hr_admin'));

alter table system_settings enable row level security;
grant select on system_settings to authenticated;
grant select, insert, update, delete on system_settings to service_role;
drop policy if exists "settings_select" on system_settings;
create policy "settings_select" on system_settings for select to authenticated
using (organization_id = auth_user_org());

alter table audit_logs enable row level security;
grant select on audit_logs to authenticated;
grant select, insert, update, delete on audit_logs to service_role;
drop policy if exists "audit_select" on audit_logs;
create policy "audit_select" on audit_logs for select to authenticated
using (organization_id = auth_user_org() and auth_user_role() in ('super_admin','hr_admin'));

-- ============================================================
-- write_audit_log() SECURITY DEFINER
-- ============================================================
create or replace function write_audit_log(
  p_action text, p_record_type text, p_record_id uuid default null,
  p_previous_values jsonb default null, p_new_values jsonb default null,
  p_ip_address text default null
)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare v_id uuid; v_org uuid; v_user uuid;
begin
  select organization_id, id into v_org, v_user from profiles where id = auth.uid() limit 1;
  insert into audit_logs (organization_id, user_id, action, record_type, record_id, previous_values, new_values, ip_address)
  values (v_org, v_user, p_action, p_record_type, p_record_id, p_previous_values, p_new_values, p_ip_address)
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function write_audit_log(text, text, uuid, jsonb, jsonb, text) from public, anon;
grant execute on function write_audit_log(text, text, uuid, jsonb, jsonb, text) to authenticated;

-- ============================================================
-- AUTO-CREATE PROFILE ON SIGNUP
-- ============================================================
create or replace function handle_new_user()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', new.email));
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function handle_new_user();
revoke execute on function handle_new_user() from public, anon;

-- ============================================================
-- SEED DATA
-- ============================================================
insert into organizations (id, name, legal_name, address, phone, email, currency)
select '11111111-1111-1111-1111-111111111111', 'StitchLine Garments (Pvt) Ltd', 'StitchLine Garments Private Limited', '124 Industrial Zone, Katunayake, Sri Lanka', '+94 31 222 3344', 'hr@stitchline.lk', 'LKR'
where not exists (select 1 from organizations where id = '11111111-1111-1111-1111-111111111111');

insert into branches (id, organization_id, name, address)
select '22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111', 'Katunayake Main Factory', '124 Industrial Zone, Katunayake'
where not exists (select 1 from branches where id = '22222222-2222-2222-2222-222222222222');

insert into departments (id, organization_id, branch_id, name, code) values
('33333333-3333-3333-3333-333333333301','11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222','Cutting','CUT'),
('33333333-3333-3333-3333-333333333302','11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222','Sewing','SEW'),
('33333333-3333-3333-3333-333333333303','11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222','Finishing','FIN')
on conflict (id) do nothing;

insert into designations (id, organization_id, name) values
('44444444-4444-4444-4444-444444444401','11111111-1111-1111-1111-111111111111','Cutting Operator'),
('44444444-4444-4444-4444-444444444402','11111111-1111-1111-1111-111111111111','Sewing Machine Operator'),
('44444444-4444-4444-4444-444444444403','11111111-1111-1111-1111-111111111111','Finishing Operator'),
('44444444-4444-4444-4444-444444444404','11111111-1111-1111-1111-111111111111','Floor Supervisor')
on conflict (id) do nothing;

insert into shifts (id, organization_id, name, start_time, end_time, break_start, break_end, grace_period_minutes, weekly_working_days, overtime_eligible) values
('55555555-5555-5555-5555-555555555501','11111111-1111-1111-1111-111111111111','Day Shift','08:00','17:00','12:00','13:00',15,6,true),
('55555555-5555-5555-5555-555555555502','11111111-1111-1111-1111-111111111111','Night Shift','20:00','05:00','00:00','01:00',15,6,true)
on conflict (id) do nothing;

insert into factory_locations (id, organization_id, branch_id, name, latitude, longitude, allowed_radius_meters, address)
select '66666666-6666-6666-6666-666666666666','11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222','Katunayake Main Gate',7.1721,79.8856,100,'124 Industrial Zone, Katunayake'
where not exists (select 1 from factory_locations where id = '66666666-6666-6666-6666-666666666666');

insert into employees (organization_id, branch_id, department_id, designation_id, shift_id, employee_code, full_name, nic_number, date_of_joining, employment_type, basic_salary, gender, phone, employment_status) values
('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222','33333333-3333-3333-3333-333333333301','44444444-4444-4444-4444-444444444404','55555555-5555-5555-5555-555555555501','EMP-0001','Nuwan Perera','199045678901V','2020-01-15','permanent',55000,'male','+94771234567','active'),
('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222','33333333-3333-3333-3333-333333333301','44444444-4444-4444-4444-444444444401','55555555-5555-5555-5555-555555555501','EMP-0002','Kasun Silva','199245678902V','2020-03-10','permanent',32000,'male','+94771234568','active'),
('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222','33333333-3333-3333-3333-333333333302','44444444-4444-4444-4444-444444444402','55555555-5555-5555-5555-555555555501','EMP-0003','Amara Fernando','198834567890V','2019-06-01','permanent',35000,'female','+94771234569','active'),
('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222','33333333-3333-3333-3333-333333333302','44444444-4444-4444-4444-444444444402','55555555-5555-5555-5555-555555555501','EMP-0004','Damayanthi Jayasinghe','199256789012V','2020-08-20','permanent',34000,'female','+94771234570','active'),
('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222','33333333-3333-3333-3333-333333333302','44444444-4444-4444-4444-444444444402','55555555-5555-5555-5555-555555555502','EMP-0005','Saman Wijesinghe','198523456789V','2018-11-05','permanent',36000,'male','+94771234571','active'),
('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222','33333333-3333-3333-3333-333333333303','44444444-4444-4444-4444-444444444403','55555555-5555-5555-5555-555555555501','EMP-0006','Priya Senanayake','199267890123V','2021-02-14','permanent',30000,'female','+94771234572','active'),
('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222','33333333-3333-3333-3333-333333333303','44444444-4444-4444-4444-444444444403','55555555-5555-5555-5555-555555555501','EMP-0007','Ruwan Bandara','199178901234V','2019-09-30','permanent',31000,'male','+94771234573','active'),
('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222','33333333-3333-3333-3333-333333333301','44444444-4444-4444-4444-444444444401','55555555-5555-5555-5555-555555555502','EMP-0008','Niluka Rajapaksha','199389012345V','2020-05-22','permanent',32000,'female','+94771234574','active'),
('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222','33333333-3333-3333-3333-333333333302','44444444-4444-4444-4444-444444444402','55555555-5555-5555-5555-555555555501','EMP-0009','Tharindu Madushanka','199490123456V','2021-07-01','contract',30000,'male','+94771234575','active'),
('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222','33333333-3333-3333-3333-333333333302','44444444-4444-4444-4444-444444444402','55555555-5555-5555-5555-555555555501','EMP-0010','Ishara Gunawardena','199501234567V','2022-01-10','permanent',33000,'female','+94771234576','active'),
('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222','33333333-3333-3333-3333-333333333303','44444444-4444-4444-4444-444444444403','55555555-5555-5555-5555-555555555501','EMP-0011','Chathura Mendis','199612345678V','2022-03-18','permanent',30000,'male','+94771234577','active'),
('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222','33333333-3333-3333-3333-333333333301','44444444-4444-4444-4444-444444444401','55555555-5555-5555-5555-555555555501','EMP-0012','Suresh Kamal','199723456789V','2022-06-25','probation',28000,'male','+94771234578','active'),
('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222','33333333-3333-3333-3333-333333333302','44444444-4444-4444-4444-444444444402','55555555-5555-5555-5555-555555555502','EMP-0013','Madhuri Shanthi','199834567890V','2022-09-12','permanent',32000,'female','+94771234579','active'),
('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222','33333333-3333-3333-3333-333333333303','44444444-4444-4444-4444-444444444403','55555555-5555-5555-5555-555555555501','EMP-0014','Nadeesha Jayawardena','199945678901V','2023-01-05','permanent',30000,'female','+94771234580','active'),
('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222','33333333-3333-3333-3333-333333333302','44444444-4444-4444-4444-444444444404','55555555-5555-5555-5555-555555555501','EMP-0015','Sujeewa Alwis','198912345678V','2017-04-03','permanent',58000,'male','+94771234581','active')
on conflict (organization_id, employee_code) do nothing;

insert into system_settings (organization_id, key, value, description) values
('11111111-1111-1111-1111-111111111111','attendance_radius_meters','100','Default GPS attendance radius in meters'),
('11111111-1111-1111-1111-111111111111','qr_token_expiry_seconds','60','Dynamic QR token lifetime'),
('11111111-1111-1111-1111-111111111111','epf_employee_rate','0.08','EPF employee contribution rate'),
('11111111-1111-1111-1111-111111111111','epf_employer_rate','0.12','EPF employer contribution rate'),
('11111111-1111-1111-1111-111111111111','etf_employer_rate','0.03','ETF employer contribution rate'),
('11111111-1111-1111-1111-111111111111','overtime_rate_multiplier','1.5','Overtime pay multiplier'),
('11111111-1111-1111-1111-111111111111','late_grace_minutes','15','Late arrival grace period')
on conflict (organization_id, key) do nothing;

-- ============================================================
-- INDEXES
-- ============================================================
create index if not exists idx_employees_org_dept on employees(organization_id, department_id);
create index if not exists idx_employees_org_status on employees(organization_id, employment_status);
create index if not exists idx_employees_code on employees(organization_id, employee_code);
create index if not exists idx_profiles_org on profiles(organization_id);
create index if not exists idx_profiles_email on profiles(email);
create index if not exists idx_audit_org on audit_logs(organization_id, created_at desc);
create index if not exists idx_departments_org on departments(organization_id);
create index if not exists idx_shifts_org on shifts(organization_id);
create index if not exists idx_branches_org on branches(organization_id);
