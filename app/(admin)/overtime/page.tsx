'use client';

import { useEffect, useState, useCallback, useMemo } from 'react';
import { useAuth, isAdmin } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase/client';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { useToast } from '@/hooks/use-toast';
import { Clock, Loader2, Plus, Trash2, TrendingUp, Wallet, CalendarClock } from 'lucide-react';

interface OvertimeEntry {
  id: string;
  employee_id: string;
  work_date: string;
  hours: number;
  hourly_rate: number;
  amount: number;
  reason: string;
  created_at: string;
  employee?: { full_name: string; employee_code: string } | null;
}

interface EmployeeOption {
  id: string;
  full_name: string;
  employee_code: string;
}

const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function formatLKR(n: number) {
  return new Intl.NumberFormat('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}

function formatDate(iso: string) {
  return new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function OvertimePage() {
  const { profile } = useAuth();
  const { toast } = useToast();
  const admin = isAdmin(profile?.role);

  const now = new Date();
  const [periodYear, setPeriodYear] = useState(now.getFullYear());
  const [periodMonth, setPeriodMonth] = useState(now.getMonth() + 1);

  const [entries, setEntries] = useState<OvertimeEntry[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [employeeId, setEmployeeId] = useState('');
  const [workDate, setWorkDate] = useState(now.toISOString().split('T')[0]);
  const [hours, setHours] = useState('');
  const [reason, setReason] = useState('');
  const [ratePreview, setRatePreview] = useState<{ hourly_rate: number; amount: number } | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<OvertimeEntry | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    if (!profile?.organization_id) return;
    setLoading(true);
    try {
      const monthStart = `${periodYear}-${String(periodMonth).padStart(2, '0')}-01`;
      const monthEnd = periodMonth === 12
        ? `${periodYear}-12-31`
        : `${periodYear}-${String(periodMonth + 1).padStart(2, '0')}-01`;

      const [otRes, empRes] = await Promise.all([
        supabase
          .from('overtime_hours')
          .select('*, employee:employees(full_name, employee_code)')
          .eq('organization_id', profile.organization_id)
          .gte('work_date', monthStart)
          .lt('work_date', monthEnd)
          .order('work_date', { ascending: false }),
        supabase
          .from('employees')
          .select('id, full_name, employee_code')
          .eq('organization_id', profile.organization_id)
          .eq('employment_status', 'active')
          .order('employee_code'),
      ]);
      if (otRes.error) throw otRes.error;
      if (empRes.error) throw empRes.error;

      setEntries((otRes.data as OvertimeEntry[]) ?? []);
      setEmployees((empRes.data as EmployeeOption[]) ?? []);
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unknown error loading overtime');
    } finally {
      setLoading(false);
    }
  }, [profile?.organization_id, periodYear, periodMonth]);

  useEffect(() => {
    if (admin) loadData();
    else setLoading(false);
  }, [admin, loadData]);

  // Live pay preview while logging
  useEffect(() => {
    const h = parseFloat(hours);
    if (!employeeId || !h || h <= 0) {
      setRatePreview(null);
      return;
    }
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase.rpc('calculate_overtime_pay', {
        p_employee_id: employeeId,
        p_hours: h,
        p_work_date: workDate,
      });
      if (cancelled) return;
      if (error || !data?.success) {
        setRatePreview(null);
      } else {
        setRatePreview({ hourly_rate: Number(data.hourly_rate), amount: Number(data.amount) });
      }
    })();
    return () => { cancelled = true; };
  }, [employeeId, hours, workDate]);

  const totals = useMemo(() => ({
    count: entries.length,
    hours: entries.reduce((s, e) => s + Number(e.hours), 0),
    amount: entries.reduce((s, e) => s + Number(e.amount), 0),
  }), [entries]);

  function openLogDialog() {
    setEmployeeId('');
    setWorkDate(now.toISOString().split('T')[0]);
    setHours('');
    setReason('');
    setRatePreview(null);
    setDialogOpen(true);
  }

  async function handleLog(e: React.FormEvent) {
    e.preventDefault();
    if (!employeeId || !workDate || !parseFloat(hours) || !reason.trim()) return;
    setSubmitting(true);
    try {
      const { data, error } = await supabase.rpc('log_overtime', {
        p_employee_id: employeeId,
        p_work_date: workDate,
        p_hours: parseFloat(hours),
        p_reason: reason.trim(),
      });
      if (error) throw error;
      if (!data?.success) throw new Error(data?.error ?? 'Failed to log overtime');

      toast({
        title: 'Overtime logged',
        description: `${parseFloat(hours)} hour(s) added to this month's pay — LKR ${formatLKR(Number(data.amount))}.`,
      });
      setDialogOpen(false);
      loadData();
    } catch (err: unknown) {
      toast({
        title: 'Could not log overtime',
        description: err instanceof Error ? err.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const { data, error } = await supabase.rpc('delete_overtime', { p_ot_id: deleteTarget.id });
      if (error) throw error;
      if (!data?.success) throw new Error(data?.error ?? 'Failed to delete entry');
      toast({ title: 'Overtime entry removed', description: 'The hours will no longer be paid.' });
      setDeleteTarget(null);
      loadData();
    } catch (err: unknown) {
      toast({
        title: 'Could not delete entry',
        description: err instanceof Error ? err.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setDeleting(false);
    }
  }

  if (!admin) {
    return (
      <div className="space-y-4">
        <h2 className="text-xl font-bold text-slate-900">Overtime</h2>
        <Card className="border-slate-200 shadow-sm">
          <CardContent className="py-10 text-center text-sm text-slate-500">
            Overtime management is only visible to HR administrators.
          </CardContent>
        </Card>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <div className="grid gap-4 md:grid-cols-3">
          {[...Array(3)].map((_, i) => <Skeleton key={i} className="h-24 w-full rounded-xl" />)}
        </div>
        <Skeleton className="h-96 w-full rounded-xl" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Overtime Management</h2>
          <p className="text-sm text-slate-500">Log overtime hours — pay is calculated automatically from salary and the configured multiplier</p>
        </div>
        <Button onClick={openLogDialog} className="gap-2">
          <Plus className="h-4 w-4" />
          Log Overtime
        </Button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          Failed to load overtime: {error}
        </div>
      )}

      {/* Totals */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="border-slate-200 shadow-sm">
          <CardContent className="pt-5 pb-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-500">Entries this month</p>
                <p className="text-2xl font-bold text-slate-900">{totals.count}</p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                <CalendarClock className="h-5 w-5" />
              </div>
            </div>
          </CardContent>
        </Card>
        <Card className="border-slate-200 shadow-sm">
          <CardContent className="pt-5 pb-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-500">Total OT hours</p>
                <p className="text-2xl font-bold text-slate-900">{totals.hours.toFixed(1)}</p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
                <Clock className="h-5 w-5" />
              </div>
            </div>
          </CardContent>
        </Card>
        <Card className="border-slate-200 shadow-sm">
          <CardContent className="pt-5 pb-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-500">Total OT pay</p>
                <p className="text-2xl font-bold text-green-700">LKR {formatLKR(totals.amount)}</p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-green-50 text-green-600">
                <TrendingUp className="h-5 w-5" />
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Period filter */}
      <Card className="border-slate-200 shadow-sm">
        <CardContent className="pt-5">
          <div className="flex items-end gap-4">
            <div className="space-y-1.5 w-40">
              <Label className="text-xs text-slate-500">Month</Label>
              <Select value={String(periodMonth)} onValueChange={(v) => setPeriodMonth(Number(v))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {monthNames.map((m, i) => (
                    <SelectItem key={m} value={String(i + 1)}>{m}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5 w-28">
              <Label className="text-xs text-slate-500">Year</Label>
              <Select value={String(periodYear)} onValueChange={(v) => setPeriodYear(Number(v))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {[now.getFullYear(), now.getFullYear() - 1].map((y) => (
                    <SelectItem key={y} value={String(y)}>{y}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <p className="pb-2 text-xs text-slate-400">{entries.length} {entries.length === 1 ? 'entry' : 'entries'}</p>
          </div>
        </CardContent>
      </Card>

      {/* Entries list */}
      <Card className="border-slate-200 shadow-sm">
        <CardContent className="p-0">
          {entries.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
                <Clock className="h-6 w-6 text-slate-400" />
              </div>
              <div>
                <p className="text-sm font-medium text-slate-700">No overtime logged</p>
                <p className="text-xs text-slate-500">Entries for {monthNames[periodMonth - 1]} {periodYear} will appear here.</p>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {entries.map((ot) => (
                <div key={ot.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-slate-800">{ot.employee?.full_name ?? '—'}</p>
                      <Badge variant="outline" className="text-[10px]">{ot.employee?.employee_code ?? ''}</Badge>
                    </div>
                    <p className="mt-1 text-sm text-slate-600">
                      {formatDate(ot.work_date)} · <span className="font-medium">{Number(ot.hours)} hour(s)</span>
                      <span className="text-slate-400"> × LKR {formatLKR(Number(ot.hourly_rate))}/hr</span>
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">Reason: {ot.reason}</p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-sm font-semibold text-green-700">+LKR {formatLKR(Number(ot.amount))}</span>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 text-red-600 hover:bg-red-50"
                      onClick={() => setDeleteTarget(ot)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Log dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Log Overtime</DialogTitle>
            <DialogDescription>
              Pay is calculated as (salary ÷ 30 ÷ 8) × configured overtime multiplier.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleLog} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Employee *</Label>
              <Select value={employeeId} onValueChange={setEmployeeId}>
                <SelectTrigger><SelectValue placeholder="Select employee" /></SelectTrigger>
                <SelectContent>
                  {employees.map((e) => (
                    <SelectItem key={e.id} value={e.id}>
                      {e.full_name} ({e.employee_code})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="ot-date">Work Date *</Label>
                <Input id="ot-date" type="date" value={workDate} max={now.toISOString().split('T')[0]} onChange={(e) => setWorkDate(e.target.value)} required />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ot-hours">Hours (0–12) *</Label>
                <Input id="ot-hours" type="number" min="0.5" max="12" step="0.5" value={hours} onChange={(e) => setHours(e.target.value)} required />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ot-reason">Reason *</Label>
              <Textarea
                id="ot-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Rush order — weekend shift"
                rows={2}
                required
              />
            </div>

            {ratePreview && (
              <div className="flex items-center justify-between rounded-lg border border-green-200 bg-green-50 px-3 py-2.5">
                <div>
                  <p className="text-xs font-medium text-green-800">Calculated pay</p>
                  <p className="text-[11px] text-green-600">LKR {formatLKR(ratePreview.hourly_rate)}/hr from current salary</p>
                </div>
                <span className="text-sm font-bold text-green-700">+LKR {formatLKR(ratePreview.amount)}</span>
              </div>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)} disabled={submitting}>Cancel</Button>
              <Button type="submit" disabled={submitting || !employeeId || !hours || !reason.trim()}>
                {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Log Overtime
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete overtime entry?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget && `${deleteTarget.employee?.full_name} — ${Number(deleteTarget.hours)} hour(s) on ${formatDate(deleteTarget.work_date)} (+LKR ${formatLKR(Number(deleteTarget.amount))}). This removes the pay from the next payroll.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); handleDelete(); }}
              className="bg-destructive hover:bg-destructive/90"
              disabled={deleting}
            >
              {deleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
