'use client';

import { useEffect, useState, useCallback } from 'react';
import { useAuth, canViewAllEmployees } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase/client';
import { AttendanceRecordWithEmployee, Department } from '@/lib/types';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import { Search, Users, UserCheck, UserX, Clock4, RefreshCw, CalendarDays, UserPlus, Loader2, UserCog } from 'lucide-react';

const statusConfig: Record<string, { label: string; class: string }> = {
  present: { label: 'Present', class: 'bg-green-100 text-green-700 border-green-200' },
  late: { label: 'Late', class: 'bg-orange-100 text-orange-700 border-orange-200' },
  absent: { label: 'Absent', class: 'bg-red-100 text-red-700 border-red-200' },
  early_departure: { label: 'Early Dep.', class: 'bg-amber-100 text-amber-700 border-amber-200' },
  incomplete: { label: 'Incomplete', class: 'bg-slate-100 text-slate-600 border-slate-200' },
  on_leave: { label: 'On Leave', class: 'bg-blue-100 text-blue-700 border-blue-200' },
  half_day: { label: 'Half Day', class: 'bg-yellow-100 text-yellow-700 border-yellow-200' },
};

const methodLabels: Record<string, string> = { gps: 'GPS', qr: 'QR', manual: 'Manual', offline: 'Offline' };

function formatTime(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

export default function AttendanceAdminPage() {
  const { profile } = useAuth();
  const { toast } = useToast();
  const canViewAll = canViewAllEmployees(profile?.role);

  const [records, setRecords] = useState<AttendanceRecordWithEmployee[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dateFilter, setDateFilter] = useState(new Date().toISOString().split('T')[0]);
  const [deptFilter, setDeptFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  // Manual entry / correction dialog state
  const [manualOpen, setManualOpen] = useState(false);
  const [manualMode, setManualMode] = useState<'create' | 'correct'>('create');
  const [manualRecord, setManualRecord] = useState<AttendanceRecordWithEmployee | null>(null);
  const [manEmpId, setManEmpId] = useState('');
  const [manCheckIn, setManCheckIn] = useState('');
  const [manCheckOut, setManCheckOut] = useState('');
  const [manStatus, setManStatus] = useState('present');
  const [manReason, setManReason] = useState('');
  const [manSubmitting, setManSubmitting] = useState(false);
  const [employees, setEmployees] = useState<Array<{ id: string; full_name: string; employee_code: string }>>([]);
  const [markingAbsent, setMarkingAbsent] = useState(false);

  const loadRecords = useCallback(async () => {
    if (!profile?.organization_id) return;
    setRefreshing(true);
    try {
      let query = supabase
        .from('attendance_records')
        .select(`
          *,
          employee:employees(id, full_name, employee_code, department_id),
          department:departments(id, name)
        `)
        .eq('organization_id', profile.organization_id)
        .eq('attendance_date', dateFilter)
        .order('check_in_at', { ascending: false });

      const { data, error: err } = await query;
      if (err) throw err;

      let filtered = (data as AttendanceRecordWithEmployee[]) ?? [];

      if (deptFilter !== 'all') {
        filtered = filtered.filter((r) => r.employee?.department_id === deptFilter);
      }
      if (statusFilter !== 'all') {
        filtered = filtered.filter((r) => r.status === statusFilter);
      }
      if (search.trim()) {
        const q = search.toLowerCase().trim();
        filtered = filtered.filter(
          (r) =>
            r.employee?.full_name?.toLowerCase().includes(q) ||
            r.employee?.employee_code?.toLowerCase().includes(q)
        );
      }

      setRecords(filtered);
      setError(null);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setRefreshing(false);
      setLoading(false);
    }
  }, [profile?.organization_id, dateFilter, deptFilter, statusFilter, search]);

  useEffect(() => {
    loadRecords();
  }, [loadRecords]);

  useEffect(() => {
    if (!profile?.organization_id) return;
    (async () => {
      const { data } = await supabase
        .from('departments')
        .select('*')
        .eq('organization_id', profile.organization_id!)
        .eq('is_active', true)
        .order('name');
      setDepartments(data as Department[] ?? []);
    })();
  }, [profile?.organization_id]);

  // Realtime: refresh when attendance changes
  useEffect(() => {
    if (!profile?.organization_id) return;
    const channel = supabase
      .channel('attendance-changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'attendance_records' }, () => {
        loadRecords();
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [profile?.organization_id, loadRecords]);

  const presentCount = records.filter((r) => r.status === 'present').length;
  const lateCount = records.filter((r) => r.status === 'late').length;
  const earlyCount = records.filter((r) => r.status === 'early_departure').length;
  const workingNow = records.filter((r) => r.check_in_at && !r.check_out_at).length;
  const absentCount = records.filter((r) => r.status === 'absent').length;

  const canManage = profile?.role === 'super_admin' || profile?.role === 'hr_admin';

  // Load active employees for the manual-entry picker
  useEffect(() => {
    if (!profile?.organization_id || !canManage) return;
    (async () => {
      const { data } = await supabase
        .from('employees')
        .select('id, full_name, employee_code')
        .eq('organization_id', profile.organization_id!)
        .eq('employment_status', 'active')
        .order('employee_code');
      setEmployees(data ?? []);
    })();
  }, [profile?.organization_id, canManage]);

  function openManualCreate() {
    setManualMode('create');
    setManualRecord(null);
    setManEmpId('');
    setManCheckIn('');
    setManCheckOut('');
    setManStatus('present');
    setManReason('');
    setManualOpen(true);
  }

  function openManualCorrect(rec: AttendanceRecordWithEmployee) {
    setManualMode('correct');
    setManualRecord(rec);
    setManEmpId(rec.employee_id ?? '');
    setManCheckIn(rec.check_in_at ? new Date(rec.check_in_at).toTimeString().slice(0, 5) : '');
    setManCheckOut(rec.check_out_at ? new Date(rec.check_out_at).toTimeString().slice(0, 5) : '');
    setManStatus(rec.status);
    setManReason('');
    setManualOpen(true);
  }

  async function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!manEmpId || !manReason.trim()) return;
    setManSubmitting(true);
    try {
      const { data, error } = await supabase.rpc('manual_attendance_entry', {
        p_employee_id: manEmpId,
        p_attendance_date: dateFilter,
        p_check_in: manCheckIn || null,
        p_check_out: manCheckOut || null,
        p_status: manStatus,
        p_reason: manReason.trim(),
      });
      if (error) throw error;
      if (!data?.success) throw new Error(data?.error ?? 'Failed to save');
      toast({
        title: manualMode === 'create' ? 'Attendance recorded' : 'Attendance corrected',
        description: `Status: ${data.status}${data.late_minutes > 0 ? `, ${data.late_minutes} min late` : ''}${data.working_hours > 0 ? `, ${data.working_hours}h worked` : ''}.`,
      });
      setManualOpen(false);
      loadRecords();
    } catch (err: unknown) {
      toast({
        title: 'Could not save attendance',
        description: err instanceof Error ? err.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setManSubmitting(false);
    }
  }

  async function handleMarkAbsents() {
    setMarkingAbsent(true);
    try {
      const { data, error } = await supabase.rpc('run_absent_detection', { p_date: dateFilter });
      if (error) throw error;
      if (!data?.success) throw new Error(data?.error ?? 'Failed to process');
      toast({
        title: data.absent_marked > 0 ? `${data.absent_marked} employee(s) marked absent` : 'No absences to mark',
        description: data.absent_marked > 0 ? `All active employees without a record on ${dateFilter} are now marked absent.` : 'Every active employee already has an attendance record for this date.',
      });
      loadRecords();
    } catch (err: unknown) {
      toast({
        title: 'Could not process attendance',
        description: err instanceof Error ? err.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setMarkingAbsent(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <div className="grid gap-4 md:grid-cols-4">
          {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-24 w-full rounded-xl" />)}
        </div>
        <Skeleton className="h-96 w-full rounded-xl" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Attendance Records</h2>
          <p className="text-sm text-slate-500">{dateFilter === new Date().toISOString().split('T')[0] ? 'Today' : dateFilter} — updates in real time</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={loadRecords} disabled={refreshing}>
            <RefreshCw className={`mr-2 h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          {canManage && (
            <>
              <Button variant="outline" size="sm" onClick={handleMarkAbsents} disabled={markingAbsent} className="text-red-600 hover:bg-red-50">
                {markingAbsent ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <UserX className="mr-2 h-4 w-4" />}
                Mark Absents
              </Button>
              <Button size="sm" onClick={openManualCreate}>
                <UserPlus className="mr-2 h-4 w-4" />
                Manual Entry
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid gap-4 md:grid-cols-4">
        <Card className="border-slate-200 shadow-sm">
          <CardContent className="pt-5 pb-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-500">Records Today</p>
                <p className="text-2xl font-bold text-slate-900">{records.length}</p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                <Users className="h-5 w-5" />
              </div>
            </div>
          </CardContent>
        </Card>
        <Card className="border-slate-200 shadow-sm">
          <CardContent className="pt-5 pb-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-500">Present</p>
                <p className="text-2xl font-bold text-green-600">{presentCount}</p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-green-50 text-green-600">
                <UserCheck className="h-5 w-5" />
              </div>
            </div>
          </CardContent>
        </Card>
        <Card className="border-slate-200 shadow-sm">
          <CardContent className="pt-5 pb-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-500">Late</p>
                <p className="text-2xl font-bold text-orange-600">{lateCount}</p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-orange-50 text-orange-600">
                <Clock4 className="h-5 w-5" />
              </div>
            </div>
          </CardContent>
        </Card>
        <Card className="border-slate-200 shadow-sm">
          <CardContent className="pt-5 pb-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-500">Working Now</p>
                <p className="text-2xl font-bold text-purple-600">{workingNow}</p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-purple-50 text-purple-600">
                <CalendarDays className="h-5 w-5" />
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <Card className="border-slate-200 shadow-sm">
        <CardContent className="pt-5">
          <div className="grid gap-3 md:grid-cols-4">
            <div className="space-y-1.5">
              <Label className="text-xs text-slate-500">Date</Label>
              <Input type="date" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-slate-500">Department</Label>
              <Select value={deptFilter} onValueChange={setDeptFilter}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Departments</SelectItem>
                  {departments.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-slate-500">Status</Label>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Statuses</SelectItem>
                  {Object.entries(statusConfig).map(([key, cfg]) => (
                    <SelectItem key={key} value={key}>{cfg.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-slate-500">Search</Label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input placeholder="Name or code…" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Records table */}
      <Card className="border-slate-200 shadow-sm">
        <CardContent className="p-0">
          {error ? (
            <div className="p-5 text-sm text-destructive">Failed to load attendance: {error}</div>
          ) : records.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
                <CalendarDays className="h-6 w-6 text-slate-400" />
              </div>
              <div>
                <p className="text-sm font-medium text-slate-700">No attendance records for this date</p>
                <p className="text-xs text-slate-500">Records appear as employees check in via GPS or QR.</p>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Employee</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Check-in</TableHead>
                    <TableHead>Check-out</TableHead>
                    <TableHead>Method</TableHead>
                    <TableHead>Distance</TableHead>
                    <TableHead>Hours</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {records.map((rec) => (
                    <TableRow
                      key={rec.id}
                      className={canManage ? 'cursor-pointer hover:bg-slate-50' : ''}
                      onClick={() => canManage && openManualCorrect(rec)}
                    >
                      <TableCell>
                        <p className="text-sm font-medium text-slate-800">{rec.employee?.full_name ?? '—'}</p>
                        <p className="text-xs text-slate-500">{rec.employee?.employee_code ?? ''}</p>
                      </TableCell>
                      <TableCell className="text-sm text-slate-600">{rec.attendance_date}</TableCell>
                      <TableCell className="text-sm">
                        <span className="text-slate-800">{formatTime(rec.check_in_at)}</span>
                        {rec.late_minutes > 0 && <span className="ml-1 text-xs text-orange-600">(+{rec.late_minutes}m)</span>}
                      </TableCell>
                      <TableCell className="text-sm text-slate-800">{formatTime(rec.check_out_at)}</TableCell>
                      <TableCell>
                        <Badge variant="secondary" className="text-xs">{methodLabels[rec.method] ?? rec.method}</Badge>
                      </TableCell>
                      <TableCell className="text-xs text-slate-500">
                        {rec.check_in_distance_meters != null ? `${Math.round(rec.check_in_distance_meters)}m` : '—'}
                      </TableCell>
                      <TableCell className="text-sm text-slate-700">
                        {rec.working_hours > 0 ? `${rec.working_hours}h` : '—'}
                        {rec.overtime_hours > 0 && <span className="text-xs text-purple-600"> (+{rec.overtime_hours}h OT)</span>}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className={statusConfig[rec.status]?.class ?? statusConfig.present.class}>
                          {statusConfig[rec.status]?.label ?? rec.status}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Manual entry / correction dialog */}
      <Dialog open={manualOpen} onOpenChange={setManualOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserCog className="h-5 w-5 text-slate-500" />
              {manualMode === 'create' ? 'Manual Attendance Entry' : 'Correct Attendance Record'}
            </DialogTitle>
            <DialogDescription>
              {manualMode === 'create'
                ? `Create an attendance record for ${dateFilter}. Late minutes and working hours are recalculated from the employee's shift.`
                : manualRecord
                  ? `Editing ${manualRecord.employee?.full_name} on ${dateFilter}. The previous values will be recorded in the audit log.`
                  : ''}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleManualSubmit} className="space-y-4">
            {manualMode === 'create' && (
              <div className="space-y-1.5">
                <Label>Employee *</Label>
                <Select value={manEmpId} onValueChange={setManEmpId} required>
                  <SelectTrigger><SelectValue placeholder="Select employee" /></SelectTrigger>
                  <SelectContent>
                    {employees.map((e) => (
                      <SelectItem key={e.id} value={e.id}>{e.full_name} ({e.employee_code})</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="man-in">Check-in (HH:MM)</Label>
                <Input id="man-in" type="time" value={manCheckIn} onChange={(e) => setManCheckIn(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="man-out">Check-out (HH:MM)</Label>
                <Input id="man-out" type="time" value={manCheckOut} onChange={(e) => setManCheckOut(e.target.value)} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Status</Label>
              <Select value={manStatus} onValueChange={setManStatus}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(statusConfig).map(([key, cfg]) => (
                    <SelectItem key={key} value={key}>{cfg.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-slate-400">Choosing "Present" will auto-switch to "Late" if check-in is past the grace period.</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="man-reason">Reason (required) *</Label>
              <Textarea
                id="man-reason"
                value={manReason}
                onChange={(e) => setManReason(e.target.value)}
                placeholder="e.g. Forgotten device — verified by supervisor at gate"
                rows={2}
                required
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setManualOpen(false)} disabled={manSubmitting}>Cancel</Button>
              <Button type="submit" disabled={manSubmitting || !manEmpId || !manReason.trim()}>
                {manSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {manualMode === 'create' ? 'Record Attendance' : 'Save Correction'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
