'use client';

import { useEffect, useState, useCallback } from 'react';
import { useAuth, canViewAllEmployees, isAdmin } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase/client';
import { LeaveRequestWithRelations, LeaveType } from '@/lib/types';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { CalendarDays, CheckCircle2, XCircle, Loader2, Clock, Inbox, PlaneTakeoff, AlertTriangle } from 'lucide-react';

const statusConfig: Record<string, { label: string; class: string }> = {
  pending: { label: 'Pending', class: 'bg-amber-100 text-amber-700 border-amber-200' },
  approved: { label: 'Approved', class: 'bg-green-100 text-green-700 border-green-200' },
  rejected: { label: 'Rejected', class: 'bg-red-100 text-red-700 border-red-200' },
  cancelled: { label: 'Cancelled', class: 'bg-slate-100 text-slate-600 border-slate-200' },
};

function formatDate(iso: string) {
  return new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function LeaveAdminPage() {
  const { profile } = useAuth();
  const { toast } = useToast();
  const canViewAll = canViewAllEmployees(profile?.role);
  const canReview = isAdmin(profile?.role) || profile?.role === 'manager';

  const [requests, setRequests] = useState<LeaveRequestWithRelations[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('pending');

  const [reviewTarget, setReviewTarget] = useState<{ request: LeaveRequestWithRelations; decision: 'approved' | 'rejected' } | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadRequests = useCallback(async () => {
    if (!profile?.organization_id) return;
    try {
      const { data, error: err } = await supabase
        .from('leave_requests')
        .select(`
          *,
          leave_type:leave_types(id, name, code, is_paid),
          employee:employees(id, full_name, employee_code, department_id),
          department:departments(id, name)
        `)
        .eq('organization_id', profile.organization_id)
        .order('created_at', { ascending: false })
        .limit(100);
      if (err) throw err;
      setRequests((data as LeaveRequestWithRelations[]) ?? []);
      setError(null);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [profile?.organization_id]);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  // Realtime refresh when requests change
  useEffect(() => {
    if (!profile?.organization_id) return;
    const channel = supabase
      .channel('leave-request-changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'leave_requests' }, () => {
        loadRequests();
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [profile?.organization_id, loadRequests]);

  async function handleReview() {
    if (!reviewTarget || !profile) return;
    setSubmitting(true);
    try {
      const { request, decision } = reviewTarget;
      const { error: upErr } = await supabase
        .from('leave_requests')
        .update({
          status: decision,
          reviewed_by: profile.id,
          reviewed_at: new Date().toISOString(),
          review_notes: reviewNotes.trim() || null,
        })
        .eq('id', request.id);
      if (upErr) throw upErr;

      await supabase.rpc('write_audit_log', {
        p_action: decision === 'approved' ? 'approve' : 'reject',
        p_record_type: 'leave_request',
        p_record_id: request.id,
        p_new_values: { status: decision, review_notes: reviewNotes.trim() || null },
      });

      toast({
        title: decision === 'approved' ? 'Leave approved' : 'Leave rejected',
        description: `${request.employee?.full_name ?? 'Request'} — ${request.leave_type?.name ?? 'leave'} ${formatDate(request.start_date)} to ${formatDate(request.end_date)}.`,
      });
      setReviewTarget(null);
      setReviewNotes('');
      loadRequests();
    } catch (err: any) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  }

  const filtered = requests.filter((r) => statusFilter === 'all' || r.status === statusFilter);
  const pendingCount = requests.filter((r) => r.status === 'pending').length;
  const approvedCount = requests.filter((r) => r.status === 'approved').length;
  const onLeaveToday = requests.filter(
    (r) => r.status === 'approved' && r.start_date <= new Date().toISOString().split('T')[0] && r.end_date >= new Date().toISOString().split('T')[0]
  ).length;

  // Quota check: used days per (employee, leave type) from approved + pending
  // requests, compared against each type's annual quota.
  const quotas: Record<string, number> = {};
  requests.forEach((r) => {
    if (r.leave_type) quotas[r.leave_type.id] = Number((r.leave_type as { annual_quota?: number }).annual_quota ?? 0);
  });
  const exceededRequestIds = new Set<string>();
  const usage: Record<string, number> = {}; // `${employee_id}:${leave_type_id}`
  requests.forEach((r) => {
    if (r.status !== 'approved' && r.status !== 'pending') return;
    const key = `${r.employee_id}:${r.leave_type_id}`;
    const used = usage[key] ?? 0;
    const quota = quotas[r.leave_type_id] ?? 0;
    if (quota > 0 && used + Number(r.days) > quota) {
      exceededRequestIds.add(r.id);
    }
    usage[key] = used + Number(r.days);
  });
  const exceededCount = requests.filter((r) => r.status === 'pending' && exceededRequestIds.has(r.id)).length;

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
          <h2 className="text-xl font-bold text-slate-900">Leave Management</h2>
          <p className="text-sm text-slate-500">Review and approve employee leave requests — updates in real time</p>
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="border-slate-200 shadow-sm">
          <CardContent className="pt-5 pb-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-500">Pending Review</p>
                <p className="text-2xl font-bold text-amber-600">{pendingCount}</p>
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
                <p className="text-sm text-slate-500">Approved (recent)</p>
                <p className="text-2xl font-bold text-green-600">{approvedCount}</p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-green-50 text-green-600">
                <CheckCircle2 className="h-5 w-5" />
              </div>
            </div>
          </CardContent>
        </Card>
        <Card className="border-slate-200 shadow-sm">
          <CardContent className="pt-5 pb-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-500">On Leave Today</p>
                <p className="text-2xl font-bold text-blue-600">{onLeaveToday}</p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                <PlaneTakeoff className="h-5 w-5" />
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Quota exceeded alert banner */}
      {exceededCount > 0 && (
        <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
          <div>
            <p className="text-sm font-semibold text-red-800">
              {exceededCount} {exceededCount === 1 ? 'request exceeds' : 'requests exceed'} the available leave balance
            </p>
            <p className="text-xs text-red-700">
              Review these requests carefully — approving them will overdraw the employee&apos;s annual quota.
            </p>
          </div>
        </div>
      )}

      {/* Filter */}
      <Card className="border-slate-200 shadow-sm">
        <CardContent className="pt-5">
          <div className="flex items-end gap-4">
            <div className="space-y-1.5 w-56">
              <Label className="text-xs text-slate-500">Status</Label>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="approved">Approved</SelectItem>
                  <SelectItem value="rejected">Rejected</SelectItem>
                  <SelectItem value="cancelled">Cancelled</SelectItem>
                  <SelectItem value="all">All</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <p className="pb-2 text-xs text-slate-400">{filtered.length} {filtered.length === 1 ? 'request' : 'requests'}</p>
          </div>
        </CardContent>
      </Card>

      {/* Request list */}
      <Card className="border-slate-200 shadow-sm">
        <CardContent className="p-0">
          {error ? (
            <div className="p-5 text-sm text-destructive">Failed to load leave requests: {error}</div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
                <Inbox className="h-6 w-6 text-slate-400" />
              </div>
              <div>
                <p className="text-sm font-medium text-slate-700">No leave requests</p>
                <p className="text-xs text-slate-500">
                  {statusFilter === 'pending' ? 'The queue is clear — new requests appear here in real time.' : 'Nothing matches this filter.'}
                </p>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filtered.map((req) => {
                const st = statusConfig[req.status] ?? statusConfig.pending;
                return (
                  <div key={req.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-slate-800">{req.employee?.full_name ?? '—'}</p>
                        <Badge variant="outline" className="text-[10px]">{req.employee?.employee_code ?? ''}</Badge>
                        {req.department?.name && <span className="text-xs text-slate-400">{req.department.name}</span>}
                        {exceededRequestIds.has(req.id) && (
                          <Badge variant="outline" className="border-red-200 bg-red-50 text-red-700">
                            <AlertTriangle className="mr-1 h-3 w-3" />
                            Exceeds balance
                          </Badge>
                        )}
                      </div>
                      <p className="mt-1 text-sm text-slate-600">
                        <span className="font-medium text-slate-700">{req.leave_type?.name ?? 'Leave'}</span>
                        {req.leave_type && !req.leave_type.is_paid && <span className="ml-1 text-xs text-amber-600">(unpaid)</span>}
                        {' — '}{formatDate(req.start_date)} to {formatDate(req.end_date)}
                        <span className="ml-1 text-slate-400">({Number(req.days)} {Number(req.days) === 1 ? 'day' : 'days'})</span>
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">Reason: {req.reason}</p>
                      {req.review_notes && (
                        <p className="mt-0.5 text-xs italic text-slate-400">Review note: {req.review_notes}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Badge variant="outline" className={st.class}>{st.label}</Badge>
                      {req.status === 'pending' && canReview && (
                        <div className="flex gap-1.5">
                          <Button
                            size="sm"
                            className="h-8 bg-green-600 hover:bg-green-700"
                            onClick={() => { setReviewTarget({ request: req, decision: 'approved' }); setReviewNotes(''); }}
                          >
                            <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                            Approve
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8 text-red-600 hover:bg-red-50"
                            onClick={() => { setReviewTarget({ request: req, decision: 'rejected' }); setReviewNotes(''); }}
                          >
                            <XCircle className="mr-1.5 h-3.5 w-3.5" />
                            Reject
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Review dialog */}
      <Dialog open={!!reviewTarget} onOpenChange={(open) => !open && setReviewTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {reviewTarget?.decision === 'approved' ? 'Approve leave request?' : 'Reject leave request?'}
            </DialogTitle>
            <DialogDescription>
              {reviewTarget?.request.employee?.full_name} — {reviewTarget?.request.leave_type?.name}{' '}
              {reviewTarget && `${formatDate(reviewTarget.request.start_date)} to ${formatDate(reviewTarget.request.end_date)} (${Number(reviewTarget.request.days)} days)`}
              {reviewTarget && exceededRequestIds.has(reviewTarget.request.id) && (
                <span className="mt-2 flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-medium text-red-700">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  This request exceeds the employee&apos;s remaining leave balance.
                </span>
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="review-notes">Review note (optional)</Label>
            <Textarea
              id="review-notes"
              value={reviewNotes}
              onChange={(e) => setReviewNotes(e.target.value)}
              placeholder="e.g. Enough team coverage that week"
              rows={3}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReviewTarget(null)} disabled={submitting}>Cancel</Button>
            <Button
              onClick={handleReview}
              disabled={submitting}
              className={reviewTarget?.decision === 'approved' ? 'bg-green-600 hover:bg-green-700' : 'bg-destructive hover:bg-destructive/90'}
            >
              {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {reviewTarget?.decision === 'approved' ? 'Approve' : 'Reject'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
