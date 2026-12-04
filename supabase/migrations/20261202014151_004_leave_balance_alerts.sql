/*
# Phase 3 — Leave Balance Alerts & Notifications

## Purpose
Adds an in-app notification system and automatic leave-balance alerting:

1. `notifications` table — per-user alerts delivered inside the app.
2. `notify_leave_request()` trigger on `leave_requests` — fires automatically
   whenever an employee submits a leave request:
   - If the request EXCEEDS the employee's remaining balance for that leave
     type, every manager of the branch, plus all HR Admins and the Super
     Admin, receives a CRITICAL "quota exceeded" alert.
   - If the request is within quota, managers and HR receive an INFO
     "new leave request" notification.
   - If the request would leave the employee with 2 days or fewer remaining,
     the EMPLOYEE receives a WARNING "low balance" alert.
   - Leave types with no fixed quota (e.g. No-pay) never trigger balance alerts.

## Balance rule
Used days = sum of `days` on the employee's own APPROVED + PENDING requests
for that leave type (excluding the new one). Remaining = annual quota - used.
This matches the balance shown in the employee portal.

## Security
1. RLS on `notifications`: a user can read and mark-read ONLY their own
   notifications (recipient_profile_id = auth.uid()).
2. INSERT happens only inside the SECURITY DEFINER trigger — no direct
   insert policy exists, so users cannot forge alerts to other users.
3. UPDATE granted only on the `is_read` column (column-level grant).
4. Grants: SELECT + UPDATE(is_read) to `authenticated`; full access for
   `service_role` (server-side jobs).

## Realtime
`notifications` is added to the `supabase_realtime` publication so the app
receives new alerts instantly without polling.
*/

-- ============================================================
-- NOTIFICATIONS TABLE
-- ============================================================
create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  recipient_profile_id uuid not null references profiles(id) on delete cascade,
  leave_request_id uuid references leave_requests(id) on delete set null,
  type text not null default 'info' check (type in ('info','quota_exceeded','low_balance')),
  severity text not null default 'info' check (severity in ('info','warning','critical')),
  title text not null,
  message text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

alter table notifications enable row level security;
grant select on notifications to authenticated;
grant update (is_read) on notifications to authenticated;
grant select, insert, update, delete on notifications to service_role;

drop policy if exists "notif_select_own" on notifications;
create policy "notif_select_own" on notifications for select to authenticated
using (recipient_profile_id = auth.uid());

drop policy if exists "notif_update_own" on notifications;
create policy "notif_update_own" on notifications for update to authenticated
using (recipient_profile_id = auth.uid())
with check (recipient_profile_id = auth.uid());

create index if not exists idx_notif_recipient on notifications(recipient_profile_id, is_read, created_at desc);

-- ============================================================
-- TRIGGER: LEAVE QUOTA ALERTS
-- ============================================================
create or replace function notify_leave_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_type record;
  v_used numeric(5,1);
  v_remaining numeric(5,1);
  v_emp_name text;
  v_emp_code text;
begin
  select * into v_type from leave_types where id = new.leave_type_id;

  select coalesce(sum(days), 0) into v_used
  from leave_requests
  where employee_id = new.employee_id
    and leave_type_id = new.leave_type_id
    and status in ('approved','pending')
    and id <> new.id;

  v_remaining := coalesce(v_type.annual_quota, 0) - v_used;

  select full_name, employee_code into v_emp_name, v_emp_code
  from employees where id = new.employee_id;

  if v_type.annual_quota > 0 and new.days > v_remaining then
    -- QUOTA EXCEEDED: critical alert to branch managers + HR + super admin
    insert into notifications (
      organization_id, recipient_profile_id, leave_request_id,
      type, severity, title, message
    )
    select
      new.organization_id, p.id, new.id,
      'quota_exceeded', 'critical',
      'Leave quota exceeded',
      v_emp_name || ' (' || v_emp_code || ') requested ' || new.days ||
        ' day(s) of ' || v_type.name || ' but only ' || greatest(v_remaining, 0) ||
        ' day(s) remain of the ' || v_type.annual_quota || '-day quota.'
    from profiles p
    where p.organization_id = new.organization_id
      and p.is_active
      and (
        p.role in ('super_admin','hr_admin')
        or (p.role = 'manager' and p.branch_id = new.branch_id)
      );

    -- The employee is also told their request overdraws the balance
    insert into notifications (
      organization_id, recipient_profile_id, leave_request_id,
      type, severity, title, message
    )
    select
      new.organization_id, p.id, new.id,
      'quota_exceeded', 'critical',
      'Leave request exceeds balance',
      'Your ' || v_type.name || ' request for ' || new.days ||
        ' day(s) exceeds your remaining balance of ' || greatest(v_remaining, 0) ||
        ' day(s). It will need special approval.'
    from profiles p
    where p.employee_id = new.employee_id;
  else
    -- Normal submission: informational alert to managers + HR
    insert into notifications (
      organization_id, recipient_profile_id, leave_request_id,
      type, severity, title, message
    )
    select
      new.organization_id, p.id, new.id,
      'info', 'info',
      'New leave request',
      v_emp_name || ' (' || v_emp_code || ') requested ' || new.days ||
        ' day(s) of ' || v_type.name || ' from ' || new.start_date || ' to ' || new.end_date || '.'
    from profiles p
    where p.organization_id = new.organization_id
      and p.is_active
      and (
        p.role in ('super_admin','hr_admin')
        or (p.role = 'manager' and p.branch_id = new.branch_id)
      );

    -- Low balance warning to the employee (2 days or fewer left after this)
    if v_type.annual_quota > 0 and (v_remaining - new.days) <= 2 then
      insert into notifications (
        organization_id, recipient_profile_id, leave_request_id,
        type, severity, title, message
      )
      select
        new.organization_id, p.id, new.id,
        'low_balance', 'warning',
        'Low leave balance',
        'After this request you will have ' || greatest(v_remaining - new.days, 0) ||
        ' day(s) of ' || v_type.name || ' remaining this year.'
      from profiles p
      where p.employee_id = new.employee_id;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_leave_request_notify on leave_requests;
create trigger trg_leave_request_notify
after insert on leave_requests
for each row execute function notify_leave_request();

-- ============================================================
-- REALTIME
-- ============================================================
alter publication supabase_realtime add table notifications;
