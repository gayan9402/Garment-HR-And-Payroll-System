/*
# Phase 3 — Leave Management

## Purpose
Adds the data layer for leave management: configurable leave types with
annual quotas, and employee leave requests with a manager/HR approval
workflow.

## New Tables
1. `leave_types` — per-organization catalog of leave categories
   (Annual, Casual, Sick, Maternity, No-pay) with annual day quotas,
   paid/unpaid flag, and active toggle.
2. `leave_requests` — one row per employee leave application: leave type,
   start/end dates, computed day count, reason, and status
   (pending / approved / rejected / cancelled) plus reviewer info and
   review notes.

## Security
- RLS on both tables.
- Leave types: readable by everyone in the org; only Super Admin and
  HR Admin can create or edit them.
- Leave requests: employees see only their own requests and can submit
  new ones for themselves. Managers see requests from their branch.
  HR/Super Admin see all org requests. Only managers/HR/super admin can
  update (approve/reject) — employees cannot self-approve.
- Grants issued to `authenticated` (the app requires sign-in) and
  `service_role` for server-side jobs.

## Seed Data
5 leave types for the demo organization (Annual 14d, Casual 7d, Sick 7d,
Maternity 84d, No-pay unlimited/unpaid).

## Notes
- Leave balances are computed on the fly from approved requests against
  each type's quota — no separate balance table to keep in sync.
- Day counts are inclusive of both start and end dates.
*/

-- ============================================================
-- LEAVE TYPES
-- ============================================================
create table if not exists leave_types (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  name text not null,
  code text not null,
  annual_quota numeric(5,1) not null default 0,
  is_paid boolean not null default true,
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, code)
);

alter table leave_types enable row level security;
grant select, insert, update on leave_types to authenticated;
grant select, insert, update, delete on leave_types to service_role;

drop policy if exists "leave_type_select" on leave_types;
create policy "leave_type_select" on leave_types for select to authenticated
using (organization_id = auth_user_org());

drop policy if exists "leave_type_insert_admin" on leave_types;
create policy "leave_type_insert_admin" on leave_types for insert to authenticated
with check (organization_id = auth_user_org() and auth_user_role() in ('super_admin','hr_admin'));

drop policy if exists "leave_type_update_admin" on leave_types;
create policy "leave_type_update_admin" on leave_types for update to authenticated
using (organization_id = auth_user_org() and auth_user_role() in ('super_admin','hr_admin'))
with check (organization_id = auth_user_org() and auth_user_role() in ('super_admin','hr_admin'));

-- ============================================================
-- LEAVE REQUESTS
-- ============================================================
create table if not exists leave_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  branch_id uuid references branches(id) on delete set null,
  employee_id uuid not null references employees(id) on delete cascade,
  leave_type_id uuid not null references leave_types(id) on delete restrict,
  start_date date not null,
  end_date date not null,
  days numeric(5,1) not null default 0,
  reason text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  review_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table leave_requests enable row level security;
grant select, insert, update on leave_requests to authenticated;
grant select, insert, update, delete on leave_requests to service_role;

-- Employees see own; managers see their branch; HR/admin see all org
drop policy if exists "leave_req_select" on leave_requests;
create policy "leave_req_select" on leave_requests for select to authenticated
using (
  organization_id = auth_user_org()
  and (
    auth_user_role() in ('super_admin','hr_admin')
    or (auth_user_role() = 'manager' and (
      branch_id is null or branch_id = auth_user_branch()
      or exists (
        select 1 from employees e
        where e.id = leave_requests.employee_id
        and (e.branch_id is null or e.branch_id = auth_user_branch())
      )
    ))
    or employee_id = auth_user_employee_id()
  )
);

-- Employees submit their own requests
drop policy if exists "leave_req_insert_self" on leave_requests;
create policy "leave_req_insert_self" on leave_requests for insert to authenticated
with check (
  organization_id = auth_user_org()
  and employee_id = auth_user_employee_id()
);

-- Managers and HR/admin approve / reject / review
drop policy if exists "leave_req_update_mgmt" on leave_requests;
create policy "leave_req_update_mgmt" on leave_requests for update to authenticated
using (
  organization_id = auth_user_org()
  and auth_user_role() in ('super_admin','hr_admin','manager')
)
with check (
  organization_id = auth_user_org()
  and auth_user_role() in ('super_admin','hr_admin','manager')
);

-- ============================================================
-- SEED LEAVE TYPES (demo org)
-- ============================================================
insert into leave_types (organization_id, name, code, annual_quota, is_paid, description) values
('11111111-1111-1111-1111-111111111111','Annual Leave','ANN',14,true,'Yearly paid vacation leave'),
('11111111-1111-1111-1111-111111111111','Casual Leave','CAS',7,true,'Short-notice personal leave'),
('11111111-1111-1111-1111-111111111111','Sick Leave','SCK',7,true,'Medical leave with proof'),
('11111111-1111-1111-1111-111111111111','Maternity Leave','MAT',84,true,'Statutory maternity leave'),
('11111111-1111-1111-1111-111111111111','No-pay Leave','NPY',0,false,'Unpaid leave of absence')
on conflict (organization_id, code) do nothing;

-- ============================================================
-- INDEXES
-- ============================================================
create index if not exists idx_leave_types_org on leave_types(organization_id);
create index if not exists idx_leave_req_emp on leave_requests(employee_id, start_date desc);
create index if not exists idx_leave_req_org_status on leave_requests(organization_id, status);
create index if not exists idx_leave_req_dates on leave_requests(organization_id, start_date, end_date);
