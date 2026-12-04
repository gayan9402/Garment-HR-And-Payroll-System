export type UserRole = 'super_admin' | 'hr_admin' | 'manager' | 'employee';

export interface Profile {
  id: string;
  organization_id: string | null;
  branch_id: string | null;
  employee_id: string | null;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Organization {
  id: string;
  name: string;
  legal_name: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  logo_url: string | null;
  currency: string;
  timezone: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Branch {
  id: string;
  organization_id: string;
  name: string;
  address: string | null;
  phone: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Department {
  id: string;
  organization_id: string;
  branch_id: string | null;
  name: string;
  code: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Designation {
  id: string;
  organization_id: string;
  name: string;
  description: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Shift {
  id: string;
  organization_id: string;
  name: string;
  start_time: string;
  end_time: string;
  break_start: string | null;
  break_end: string | null;
  grace_period_minutes: number;
  weekly_working_days: number;
  overtime_eligible: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface FactoryLocation {
  id: string;
  organization_id: string;
  branch_id: string | null;
  name: string;
  latitude: number;
  longitude: number;
  allowed_radius_meters: number;
  address: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Employee {
  id: string;
  organization_id: string;
  branch_id: string | null;
  department_id: string | null;
  designation_id: string | null;
  shift_id: string | null;
  employee_code: string;
  full_name: string;
  profile_photo_url: string | null;
  nic_number: string | null;
  date_of_birth: string | null;
  gender: 'male' | 'female' | 'other' | null;
  phone: string | null;
  address: string | null;
  emergency_contact: string | null;
  date_of_joining: string;
  employment_type: 'permanent' | 'contract' | 'probation' | 'intern';
  basic_salary: number;
  epf_number: string | null;
  etf_number: string | null;
  bank_name: string | null;
  bank_account_number: string | null;
  employment_status: 'active' | 'inactive' | 'terminated' | 'resigned';
  created_at: string;
  updated_at: string;
}

export interface EmployeeWithRelations extends Employee {
  department?: { id: string; name: string } | null;
  designation?: { id: string; name: string } | null;
  shift?: { id: string; name: string; start_time?: string; end_time?: string } | null;
  branch?: { id: string; name: string } | null;
}

export interface SystemSetting {
  id: string;
  organization_id: string;
  key: string;
  value: unknown;
  description: string | null;
  created_at: string;
  updated_at: string;
}

export interface AttendanceRecord {
  id: string;
  organization_id: string;
  branch_id: string | null;
  employee_id: string;
  attendance_date: string;
  check_in_at: string | null;
  check_out_at: string | null;
  method: 'gps' | 'qr' | 'manual' | 'offline';
  check_in_latitude: number | null;
  check_in_longitude: number | null;
  check_in_distance_meters: number | null;
  check_out_latitude: number | null;
  check_out_longitude: number | null;
  check_out_distance_meters: number | null;
  status: 'present' | 'late' | 'absent' | 'half_day' | 'on_leave' | 'holiday' | 'weekly_off' | 'early_departure' | 'incomplete';
  late_minutes: number;
  early_departure_minutes: number;
  working_hours: number;
  overtime_hours: number;
  break_duration_minutes: number;
  is_offline: boolean;
  is_locked: boolean;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface AttendanceRecordWithEmployee extends AttendanceRecord {
  employee?: { id: string; full_name: string; employee_code: string; department_id: string | null } | null;
  department?: { id: string; name: string } | null;
}

export interface QrToken {
  id: string;
  organization_id: string;
  branch_id: string | null;
  token: string;
  purpose: 'attendance' | 'checkout';
  expires_at: string;
  used_at: string | null;
  used_by_employee_id: string | null;
  is_active: boolean;
  created_at: string;
}

export interface EmployeeDevice {
  id: string;
  organization_id: string;
  employee_id: string;
  device_name: string | null;
  device_fingerprint: string | null;
  platform: string | null;
  user_agent: string | null;
  verification_status: 'pending' | 'verified' | 'revoked';
  registered_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AttendanceCorrection {
  id: string;
  organization_id: string;
  attendance_record_id: string | null;
  employee_id: string;
  requested_check_in: string | null;
  requested_check_out: string | null;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface LeaveType {
  id: string;
  organization_id: string;
  name: string;
  code: string;
  annual_quota: number;
  is_paid: boolean;
  description: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface LeaveRequest {
  id: string;
  organization_id: string;
  branch_id: string | null;
  employee_id: string;
  leave_type_id: string;
  start_date: string;
  end_date: string;
  days: number;
  reason: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface LeaveRequestWithRelations extends LeaveRequest {
  leave_type?: { id: string; name: string; code: string; is_paid: boolean } | null;
  employee?: { id: string; full_name: string; employee_code: string; department_id: string | null } | null;
  department?: { id: string; name: string } | null;
}

export interface Notification {
  id: string;
  organization_id: string;
  recipient_profile_id: string;
  leave_request_id: string | null;
  type: 'info' | 'quota_exceeded' | 'low_balance';
  severity: 'info' | 'warning' | 'critical';
  title: string;
  message: string;
  is_read: boolean;
  created_at: string;
}

export interface AuditLog {
  id: string;
  organization_id: string | null;
  user_id: string | null;
  action: string;
  record_type: string;
  record_id: string | null;
  previous_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  ip_address: string | null;
  created_at: string;
}
