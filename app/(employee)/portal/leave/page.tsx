'use client';

import { useEffect, useState, useCallback } from 'react';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase/client';
import { LeaveRequest, LeaveType } from '@/lib/types';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { CalendarPlus, Loader2, PlaneTakeoff } from 'lucide-react';

const statusConfig: Record<string, { label: string; class: string }> = {
  pending: { label: 'Pending', class: 'bg-amber-100 text-amber-700 border-amber-200' },
  approved: { label: 'Approved', class: 'bg-green-100 text-green-700 border-green-200' },
  rejected: { label: 'Rejected', class: 'bg-red-100 text-red-700 border-red-200' },
  cancelled: { label: 'Cancelled', class: 'bg-slate-100 text-slate-600 border-slate-200' },
};

function formatDate(iso: string) {
  return new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function daysBetween(start: string, end: string): number {
  const s = new Date(start + 'T00:00:00');
  const e = new Date(end + 'T00:00:00');
  return Math.floor((e.getTime() - s.getTime()) / 86400000) + 1;
}

export default function PortalLeavePage() {
  const { profile } = useAuth();
  const { toast } = useToast();

  const [types, setTypes] = useState<LeaveType[]>([]);
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [typeId, setTypeId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [reason, setReason] = useState('');

  const loadData = useCallback(async () => {
    if (!profile?.employee_id || !profile?.organization_id) return;
    try {
      const [typesRes, reqRes] = await Promise.all([
        supabase
          .from('leave_types')
          .select('*')
          .eq('organization_id', profile.organization_id)
          .eq('is_active', true)
          .order('name'),
        supabase
          .from('leave_requests')
          .select('*')
          .eq('employee_id', profile.employee_id)
          .order('created_at', { ascending: false })
          .limit(30),
      ]);
      if (typesRes.error) throw typesRes.error;
      if (reqRes.error) throw reqRes.error;
      setTypes((typesRes.data as LeaveType[]) ?? []);
      setRequests((reqRes.data as LeaveRequest[]) ?? []);
      setError(null);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [profile?.employee_id, profile?.organization_id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Used days per leave type (approved + pending count against balance)
  const usedByType: Record<string, number> = {};
  requests.forEach((r) => {
    if (r.status === 'approved' || r.status === 'pending') {
      usedByType[r.leave_type_id] = (usedByType[r.leave_type_id] ?? 0) + Number(r.days);
    }
  });

  function openApply() {
    setTypeId('');
    setStartDate('');
    setEndDate('');
    setReason('');
    setFormError(null);
    setDialogOpen(true);
  }

  async function handleApply(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!typeId || !startDate || !endDate || !reason.trim()) {
      setFormError('Please fill in all fields.');
      return;
    }
    if (endDate < startDate) {
      setFormError('End date must be on or after the start date.');
      return;
    }
    const days = daysBetween(startDate, endDate);
    if (days <= 0) {
      setFormError('Please select a valid date range.');
      return;
    }
    const type = types.find((t) => t.id === typeId);
    let overQuota = false;
    let remainingAfter = 0;
    if (type && type.annual_quota > 0) {
      const alreadyUsed = usedByType[typeId] ?? 0;
      remainingAfter = type.annual_quota - alreadyUsed - days;
      if (remainingAfter < 0) overQuota = true;
    }
    if (overQuota && !reason.trim()) return;

    if (!profile?.employee_id || !profile?.organization_id) return;

    setSubmitting(true);
    try {
      const { error: insErr } = await supabase.from('leave_requests').insert({
        organization_id: profile.organization_id,
        branch_id: profile.branch_id,
        employee_id: profile.employee_id,
        leave_type_id: typeId,
        start_date: startDate,
        end_date: endDate,
        days,
        reason: reason.trim(),
        status: 'pending',
      });
      if (insErr) throw insErr;

      toast({
        title: overQuota ? 'Request submitted — exceeds your balance' : 'Leave request submitted',
        description: overQuota
          ? `This exceeds your remaining balance by ${Math.abs(remainingAfter)} day(s). Your supervisor and HR have been alerted for special approval.`
          : 'Your supervisor or HR will review it shortly.',
      });
      setDialogOpen(false);
      loadData();
    } catch (err: any) {
      setFormError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-3 p-5 pt-8">
        <Skeleton className="h-8 w-48" />
        {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-20 w-full rounded-xl" />)}
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-5 pt-8">
        <Card className="border-destructive/30">
          <CardContent className="pt-6 text-sm text-destructive">Failed to load leave data: {error}</CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-4 p-5 pt-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">My Leave</h1>
          <p className="text-sm text-slate-500">Balances and your recent requests</p>
        </div>
        <Button onClick={openApply} className="gap-2">
          <CalendarPlus className="h-4 w-4" />
          Apply
        </Button>
      </div>

      {/* Balances */}
      <Card className="border-slate-200 shadow-sm">
        <CardContent className="pt-5">
          <h2 className="mb-3 text-sm font-semibold text-slate-700">Leave Balances</h2>
          {types.length === 0 ? (
            <p className="text-xs text-slate-400">No leave types configured yet.</p>
          ) : (
            <div className="space-y-2">
              {types.map((t) => {
                const used = usedByType[t.id] ?? 0;
                const remaining = t.annual_quota > 0 ? Math.max(0, t.annual_quota - used) : null;
                return (
                  <div key={t.id} className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50/50 px-3 py-2.5">
                    <div>
                      <p className="text-sm font-medium text-slate-700">
                        {t.name}
                        {!t.is_paid && <span className="ml-1.5 text-[11px] text-amber-600">unpaid</span>}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {t.annual_quota > 0 ? `${used} used of ${t.annual_quota} days` : 'No fixed quota'}
                      </p>
                    </div>
                    {remaining !== null && (
                      <Badge variant="secondary" className={remaining <= 2 ? 'bg-amber-100 text-amber-700' : 'bg-blue-100 text-blue-700'}>
                        {remaining} left
                      </Badge>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Requests */}
      <Card className="border-slate-200 shadow-sm">
        <CardContent className="pt-5">
          <h2 className="mb-3 text-sm font-semibold text-slate-700">My Requests</h2>
          {requests.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-8 text-center">
              <PlaneTakeoff className="h-8 w-8 text-slate-300" />
              <p className="text-sm text-slate-500">No leave requests yet</p>
              <p className="text-xs text-slate-400">Tap Apply to submit your first request.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {requests.map((r) => {
                const st = statusConfig[r.status] ?? statusConfig.pending;
                const type = types.find((t) => t.id === r.leave_type_id);
                return (
                  <div key={r.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-700">{type?.name ?? 'Leave'}</p>
                      <p className="text-xs text-slate-500">
                        {formatDate(r.start_date)} – {formatDate(r.end_date)} · {Number(r.days)} {Number(r.days) === 1 ? 'day' : 'days'}
                      </p>
                    </div>
                    <Badge variant="outline" className={st.class}>{st.label}</Badge>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Apply dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Apply for Leave</DialogTitle>
            <DialogDescription>Your request will be reviewed by your supervisor or HR.</DialogDescription>
          </DialogHeader>

          <form onSubmit={handleApply} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="leave-type">Leave Type *</Label>
              <Select value={typeId} onValueChange={setTypeId}>
                <SelectTrigger><SelectValue placeholder="Select type" /></SelectTrigger>
                <SelectContent>
                  {types.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.name}{!t.is_paid ? ' (unpaid)' : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="leave-start">Start Date *</Label>
                <Input id="leave-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="leave-end">End Date *</Label>
                <Input id="leave-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} required />
              </div>
            </div>
            {startDate && endDate && endDate >= startDate && (
              <p className="text-xs text-slate-500">{daysBetween(startDate, endDate)} day(s) requested</p>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="leave-reason">Reason *</Label>
              <Textarea
                id="leave-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Briefly explain the reason for leave"
                rows={3}
                required
              />
            </div>

            {formError && (
              <div className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{formError}</div>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)} disabled={submitting}>Cancel</Button>
              <Button type="submit" disabled={submitting}>
                {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Submit Request
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
