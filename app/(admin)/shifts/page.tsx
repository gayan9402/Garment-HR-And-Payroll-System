'use client';

import { useEffect, useState, useCallback } from 'react';
import { useAuth, isAdmin } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase/client';
import { Shift } from '@/lib/types';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { Plus, Pencil, Clock, Loader2, Sunset, Moon, Sun, Ban } from 'lucide-react';

interface ShiftFormState {
  name: string;
  start_time: string;
  end_time: string;
  break_start: string;
  break_end: string;
  grace_period_minutes: string;
  weekly_working_days: string;
  overtime_eligible: boolean;
}

const emptyForm: ShiftFormState = {
  name: '',
  start_time: '08:00',
  end_time: '17:00',
  break_start: '12:00',
  break_end: '13:00',
  grace_period_minutes: '15',
  weekly_working_days: '6',
  overtime_eligible: true,
};

function isCrossMidnight(start: string, end: string): boolean {
  return end <= start;
}

function shiftIcon(start: string) {
  const hour = parseInt(start.split(':')[0] ?? '8', 10);
  if (hour >= 18 || hour < 4) return Moon;
  if (hour >= 12) return Sunset;
  return Sun;
}

function formatBreak(s: Shift) {
  if (!s.break_start || !s.break_end) return 'No break set';
  return `${s.break_start.slice(0, 5)} – ${s.break_end.slice(0, 5)}`;
}

export default function ShiftsPage() {
  const { profile } = useAuth();
  const canManage = isAdmin(profile?.role);
  const { toast } = useToast();

  const [shifts, setShifts] = useState<Shift[]>([]);
  const [employeeCounts, setEmployeeCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Shift | null>(null);
  const [form, setForm] = useState<ShiftFormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [deactivateTarget, setDeactivateTarget] = useState<Shift | null>(null);

  const loadShifts = useCallback(async () => {
    if (!profile?.organization_id) return;
    setLoading(true);
    try {
      const { data: shiftData, error: err } = await supabase
        .from('shifts')
        .select('*')
        .eq('organization_id', profile.organization_id)
        .order('start_time');
      if (err) throw err;
      setShifts((shiftData as Shift[]) ?? []);

      // Count active employees per shift
      const { data: empData } = await supabase
        .from('employees')
        .select('shift_id')
        .eq('organization_id', profile.organization_id)
        .eq('employment_status', 'active');
      const counts: Record<string, number> = {};
      ((empData as { shift_id: string | null }[]) ?? []).forEach((e) => {
        if (e.shift_id) counts[e.shift_id] = (counts[e.shift_id] ?? 0) + 1;
      });
      setEmployeeCounts(counts);
      setError(null);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [profile?.organization_id]);

  useEffect(() => {
    loadShifts();
  }, [loadShifts]);

  function openCreate() {
    setEditing(null);
    setForm(emptyForm);
    setFormError(null);
    setDialogOpen(true);
  }

  function openEdit(shift: Shift) {
    setEditing(shift);
    setForm({
      name: shift.name,
      start_time: shift.start_time.slice(0, 5),
      end_time: shift.end_time.slice(0, 5),
      break_start: shift.break_start?.slice(0, 5) ?? '',
      break_end: shift.break_end?.slice(0, 5) ?? '',
      grace_period_minutes: String(shift.grace_period_minutes),
      weekly_working_days: String(shift.weekly_working_days),
      overtime_eligible: shift.overtime_eligible,
    });
    setFormError(null);
    setDialogOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!form.name.trim()) {
      setFormError('Shift name is required.');
      return;
    }
    if (form.start_time >= form.end_time && !isCrossMidnight(form.start_time, form.end_time)) {
      // end <= start means cross-midnight, which is allowed; equal is invalid
      if (form.start_time === form.end_time) {
        setFormError('Start and end time cannot be the same.');
        return;
      }
    }
    if (form.break_start && form.break_end && form.break_start >= form.break_end) {
      setFormError('Break start must be before break end.');
      return;
    }
    const grace = parseInt(form.grace_period_minutes, 10);
    if (isNaN(grace) || grace < 0 || grace > 120) {
      setFormError('Grace period must be between 0 and 120 minutes.');
      return;
    }
    const workDays = parseInt(form.weekly_working_days, 10);
    if (isNaN(workDays) || workDays < 1 || workDays > 7) {
      setFormError('Weekly working days must be between 1 and 7.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        organization_id: profile!.organization_id!,
        name: form.name.trim(),
        start_time: form.start_time,
        end_time: form.end_time,
        break_start: form.break_start || null,
        break_end: form.break_end || null,
        grace_period_minutes: grace,
        weekly_working_days: workDays,
        overtime_eligible: form.overtime_eligible,
        is_active: editing ? editing.is_active : true,
      };

      if (editing) {
        const { error: upErr } = await supabase.from('shifts').update(payload).eq('id', editing.id);
        if (upErr) throw upErr;
        await supabase.rpc('write_audit_log', {
          p_action: 'update',
          p_record_type: 'shift',
          p_record_id: editing.id,
          p_new_values: payload,
        });
        toast({ title: 'Shift updated', description: `${payload.name} has been saved.` });
      } else {
        const { data: inserted, error: insErr } = await supabase
          .from('shifts')
          .insert(payload)
          .select()
          .maybeSingle();
        if (insErr) throw insErr;
        if (inserted) {
          await supabase.rpc('write_audit_log', {
            p_action: 'create',
            p_record_type: 'shift',
            p_record_id: inserted.id,
            p_new_values: payload,
          });
        }
        toast({ title: 'Shift created', description: `${payload.name} is now available to assign.` });
      }

      setDialogOpen(false);
      loadShifts();
    } catch (err: any) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDeactivate() {
    if (!deactivateTarget) return;
    try {
      const newActive = !deactivateTarget.is_active;
      const { error: upErr } = await supabase
        .from('shifts')
        .update({ is_active: newActive })
        .eq('id', deactivateTarget.id);
      if (upErr) throw upErr;
      await supabase.rpc('write_audit_log', {
        p_action: newActive ? 'activate' : 'deactivate',
        p_record_type: 'shift',
        p_record_id: deactivateTarget.id,
        p_new_values: { is_active: newActive },
      });
      toast({
        title: newActive ? 'Shift activated' : 'Shift deactivated',
        description: `${deactivateTarget.name} is now ${newActive ? 'available' : 'hidden'} for new assignments.`,
      });
      setDeactivateTarget(null);
      loadShifts();
    } catch (err: any) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <div className="grid gap-4 md:grid-cols-2">
          {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-44 w-full rounded-xl" />)}
        </div>
      </div>
    );
  }

  if (error) {
    return <Card><CardContent className="pt-6 text-sm text-destructive">Failed to load shifts: {error}</CardContent></Card>;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Shift Management</h2>
          <p className="text-sm text-slate-500">Define work schedules, grace periods, and overtime eligibility</p>
        </div>
        {canManage && (
          <Button onClick={openCreate} className="gap-2">
            <Plus className="h-4 w-4" />
            Add Shift
          </Button>
        )}
      </div>

      {shifts.length === 0 ? (
        <Card className="border-slate-200">
          <CardContent className="flex flex-col items-center justify-center gap-3 py-16 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
              <Clock className="h-6 w-6 text-slate-400" />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-700">No shifts defined</p>
              <p className="text-xs text-slate-500">Create your first shift to start assigning schedules.</p>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {shifts.map((shift) => {
            const Icon = shiftIcon(shift.start_time);
            const crossMidnight = isCrossMidnight(shift.start_time, shift.end_time);
            const count = employeeCounts[shift.id] ?? 0;
            return (
              <Card key={shift.id} className={`border-slate-200 shadow-sm transition-shadow hover:shadow-md ${!shift.is_active ? 'opacity-60' : ''}`}>
                <CardContent className="pt-5">
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${shift.is_active ? 'bg-primary/10 text-primary' : 'bg-slate-100 text-slate-400'}`}>
                        <Icon className="h-5 w-5" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="font-semibold text-slate-900">{shift.name}</p>
                          {!shift.is_active && (
                            <Badge variant="outline" className="bg-slate-100 text-slate-500 border-slate-200 text-[10px]">
                              Inactive
                            </Badge>
                          )}
                        </div>
                        <p className="text-sm text-slate-500">
                          {shift.start_time.slice(0, 5)} – {shift.end_time.slice(0, 5)}
                          {crossMidnight && <span className="ml-1 text-[11px] text-amber-600">(crosses midnight)</span>}
                        </p>
                      </div>
                    </div>
                    {canManage && (
                      <div className="flex gap-1">
                        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openEdit(shift)}>
                          <Pencil className="h-4 w-4 text-slate-500" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 hover:bg-red-50"
                          onClick={() => setDeactivateTarget(shift)}
                          title={shift.is_active ? 'Deactivate' : 'Activate'}
                        >
                          <Ban className={`h-4 w-4 ${shift.is_active ? 'text-red-500' : 'text-green-600'}`} />
                        </Button>
                      </div>
                    )}
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
                    <div className="rounded-lg bg-slate-50 px-3 py-2">
                      <p className="text-[11px] text-slate-500">Break</p>
                      <p className="font-medium text-slate-700">{formatBreak(shift)}</p>
                    </div>
                    <div className="rounded-lg bg-slate-50 px-3 py-2">
                      <p className="text-[11px] text-slate-500">Grace period</p>
                      <p className="font-medium text-slate-700">{shift.grace_period_minutes} min</p>
                    </div>
                    <div className="rounded-lg bg-slate-50 px-3 py-2">
                      <p className="text-[11px] text-slate-500">Work days / week</p>
                      <p className="font-medium text-slate-700">{shift.weekly_working_days} days</p>
                    </div>
                    <div className="rounded-lg bg-slate-50 px-3 py-2">
                      <p className="text-[11px] text-slate-500">Overtime</p>
                      <p className={`font-medium ${shift.overtime_eligible ? 'text-purple-600' : 'text-slate-500'}`}>
                        {shift.overtime_eligible ? 'Eligible' : 'Not eligible'}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center gap-2 text-xs text-slate-500">
                    <span>{count} {count === 1 ? 'employee' : 'employees'} assigned</span>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create/Edit dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit Shift' : 'Add New Shift'}</DialogTitle>
            <DialogDescription>
              {editing ? 'Update this shift. Assigned employees keep their schedule until reassigned.' : 'Define a new work schedule for your factory.'}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="shift-name">Shift Name *</Label>
              <Input
                id="shift-name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Morning Shift"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="shift-start">Start Time *</Label>
                <Input
                  id="shift-start"
                  type="time"
                  value={form.start_time}
                  onChange={(e) => setForm({ ...form, start_time: e.target.value })}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="shift-end">End Time *</Label>
                <Input
                  id="shift-end"
                  type="time"
                  value={form.end_time}
                  onChange={(e) => setForm({ ...form, end_time: e.target.value })}
                  required
                />
              </div>
              {isCrossMidnight(form.start_time, form.end_time) && (
                <p className="col-span-2 text-xs text-amber-600">This shift crosses midnight (ends on the next day).</p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="break-start">Break Start</Label>
                <Input
                  id="break-start"
                  type="time"
                  value={form.break_start}
                  onChange={(e) => setForm({ ...form, break_start: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="break-end">Break End</Label>
                <Input
                  id="break-end"
                  type="time"
                  value={form.break_end}
                  onChange={(e) => setForm({ ...form, break_end: e.target.value })}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="grace">Grace Period (minutes)</Label>
                <Input
                  id="grace"
                  type="number"
                  min="0"
                  max="120"
                  value={form.grace_period_minutes}
                  onChange={(e) => setForm({ ...form, grace_period_minutes: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="workdays">Working Days / Week</Label>
                <Input
                  id="workdays"
                  type="number"
                  min="1"
                  max="7"
                  value={form.weekly_working_days}
                  onChange={(e) => setForm({ ...form, weekly_working_days: e.target.value })}
                />
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-slate-200 px-4 py-3">
              <div>
                <p className="text-sm font-medium text-slate-700">Overtime eligible</p>
                <p className="text-xs text-slate-500">Hours worked beyond shift end count as overtime</p>
              </div>
              <Switch
                checked={form.overtime_eligible}
                onCheckedChange={(checked) => setForm({ ...form, overtime_eligible: checked })}
              />
            </div>

            {formError && (
              <div className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{formError}</div>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {editing ? 'Save Changes' : 'Create Shift'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Deactivate confirmation handled inline via dialog-less pattern */}
      <Dialog open={!!deactivateTarget} onOpenChange={(open) => !open && setDeactivateTarget(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{deactivateTarget?.is_active ? 'Deactivate shift?' : 'Activate shift?'}</DialogTitle>
            <DialogDescription>
              {deactivateTarget?.is_active
                ? `${deactivateTarget?.name} will be hidden from new assignments. Current ${employeeCounts[deactivateTarget?.id ?? ''] ?? 0} assigned employees keep their schedule. You can re-activate it later.`
                : `${deactivateTarget?.name} will become available for assignment again.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeactivateTarget(null)}>Cancel</Button>
            <Button onClick={handleDeactivate} className={deactivateTarget?.is_active ? 'bg-destructive hover:bg-destructive/90' : ''}>
              {deactivateTarget?.is_active ? 'Deactivate' : 'Activate'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
