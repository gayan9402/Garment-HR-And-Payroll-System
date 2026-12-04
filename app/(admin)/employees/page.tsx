'use client';

import { useEffect, useState, useCallback } from 'react';
import { useAuth, canManageEmployees } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase/client';
import { EmployeeWithRelations, Department } from '@/lib/types';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Search, Plus, Eye, Pencil, UserX, Users, Loader2 } from 'lucide-react';
import { EmployeeFormDialog } from '@/components/admin/employee-form-dialog';
import { EmployeeViewDialog } from '@/components/admin/employee-view-dialog';
import { useToast } from '@/hooks/use-toast';

const statusColors: Record<string, string> = {
  active: 'bg-green-100 text-green-700 border-green-200',
  inactive: 'bg-slate-100 text-slate-600 border-slate-200',
  terminated: 'bg-red-100 text-red-700 border-red-200',
  resigned: 'bg-amber-100 text-amber-700 border-amber-200',
};

export default function EmployeesPage() {
  const { profile } = useAuth();
  const { toast } = useToast();
  const canManage = canManageEmployees(profile?.role);

  const [employees, setEmployees] = useState<EmployeeWithRelations[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const [formOpen, setFormOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<EmployeeWithRelations | null>(null);
  const [viewingEmployee, setViewingEmployee] = useState<EmployeeWithRelations | null>(null);
  const [viewOpen, setViewOpen] = useState(false);
  const [deactivateTarget, setDeactivateTarget] = useState<EmployeeWithRelations | null>(null);
  const [deactivating, setDeactivating] = useState(false);

  const loadEmployees = useCallback(async () => {
    if (!profile?.organization_id) return;
    setLoading(true);
    setError(null);
    try {
      let query = supabase
        .from('employees')
        .select(`
          *,
          department:departments(id, name),
          designation:designations(id, name),
          shift:shifts(id, name),
          branch:branches(id, name)
        `)
        .eq('organization_id', profile.organization_id)
        .order('employee_code');

      if (deptFilter !== 'all') {
        query = query.eq('department_id', deptFilter);
      }
      if (statusFilter !== 'all') {
        query = query.eq('employment_status', statusFilter);
      }

      const { data, error: queryErr } = await query;
      if (queryErr) throw queryErr;

      let filtered = data as EmployeeWithRelations[];
      if (search.trim()) {
        const q = search.toLowerCase().trim();
        filtered = filtered.filter(
          (e) =>
            e.full_name.toLowerCase().includes(q) ||
            e.employee_code.toLowerCase().includes(q) ||
            (e.nic_number ?? '').toLowerCase().includes(q) ||
            (e.phone ?? '').toLowerCase().includes(q)
        );
      }

      setEmployees(filtered);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [profile?.organization_id, deptFilter, statusFilter, search]);

  useEffect(() => {
    if (!profile?.organization_id) return;
    (async () => {
      const { data } = await supabase
        .from('departments')
        .select('*')
        .eq('organization_id', profile.organization_id)
        .eq('is_active', true)
        .order('name');
      setDepartments(data as Department[] ?? []);
    })();
  }, [profile?.organization_id]);

  useEffect(() => {
    loadEmployees();
  }, [loadEmployees]);

  function handleAdd() {
    setEditingEmployee(null);
    setFormOpen(true);
  }

  function handleEdit(emp: EmployeeWithRelations) {
    setEditingEmployee(emp);
    setFormOpen(true);
  }

  function handleView(emp: EmployeeWithRelations) {
    setViewingEmployee(emp);
    setViewOpen(true);
  }

  async function handleConfirmDeactivate() {
    if (!deactivateTarget) return;
    setDeactivating(true);
    try {
      const { data: prevRow } = await supabase
        .from('employees')
        .select('*')
        .eq('id', deactivateTarget.id)
        .maybeSingle();

      const { error: updateErr } = await supabase
        .from('employees')
        .update({ employment_status: 'inactive' })
        .eq('id', deactivateTarget.id);
      if (updateErr) throw updateErr;

      await supabase.rpc('write_audit_log', {
        p_action: 'deactivate',
        p_record_type: 'employee',
        p_record_id: deactivateTarget.id,
        p_previous_values: prevRow ?? null,
        p_new_values: { employment_status: 'inactive' },
      });

      toast({ title: 'Employee deactivated', description: `${deactivateTarget.full_name} has been marked inactive.` });
      setDeactivateTarget(null);
      loadEmployees();
    } catch (err: any) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    } finally {
      setDeactivating(false);
    }
  }

  function formatLKR(v: number) {
    return new Intl.NumberFormat('en-LK', { style: 'currency', currency: 'LKR', maximumFractionDigits: 0 }).format(v);
  }

  return (
    <div className="space-y-5">
      {/* Header bar */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-slate-900">All Employees</h2>
          <p className="text-sm text-slate-500">
            {employees.length} {employees.length === 1 ? 'employee' : 'employees'} on record
          </p>
        </div>
        {canManage && (
          <Button onClick={handleAdd} className="gap-2">
            <Plus className="h-4 w-4" />
            Add Employee
          </Button>
        )}
      </div>

      {/* Filters */}
      <Card className="border-slate-200 shadow-sm">
        <CardContent className="pt-5">
          <div className="grid gap-3 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label className="text-xs text-slate-500">Search</Label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  placeholder="Name, code, NIC, phone…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-9"
                />
              </div>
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
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="inactive">Inactive</SelectItem>
                  <SelectItem value="terminated">Terminated</SelectItem>
                  <SelectItem value="resigned">Resigned</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Table */}
      <Card className="border-slate-200 shadow-sm">
        <CardContent className="p-0">
          {loading ? (
            <div className="space-y-3 p-5">
              {[...Array(5)].map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}
            </div>
          ) : error ? (
            <div className="p-5 text-sm text-destructive">Failed to load employees: {error}</div>
          ) : employees.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
                <Users className="h-6 w-6 text-slate-400" />
              </div>
              <div>
                <p className="text-sm font-medium text-slate-700">No employees found</p>
                <p className="text-xs text-slate-500">Try adjusting your filters or add a new employee.</p>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="w-[250px]">Employee</TableHead>
                    <TableHead>Code</TableHead>
                    <TableHead>Department</TableHead>
                    <TableHead>Designation</TableHead>
                    <TableHead>Shift</TableHead>
                    <TableHead className="text-right">Salary</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {employees.map((emp) => {
                    const initials = emp.full_name.split(' ').map((n) => n[0]).slice(0, 2).join('').toUpperCase();
                    return (
                      <TableRow key={emp.id} className="group">
                        <TableCell>
                          <div className="flex items-center gap-3">
                            <Avatar className="h-9 w-9 border border-slate-200">
                              <AvatarFallback className="bg-primary text-xs font-semibold text-white">{initials}</AvatarFallback>
                            </Avatar>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-slate-800">{emp.full_name}</p>
                              <p className="truncate text-xs text-slate-500">{emp.phone ?? '—'}</p>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="font-mono text-xs text-slate-600">{emp.employee_code}</TableCell>
                        <TableCell className="text-sm text-slate-600">{emp.department?.name ?? '—'}</TableCell>
                        <TableCell className="text-sm text-slate-600">{emp.designation?.name ?? '—'}</TableCell>
                        <TableCell className="text-sm text-slate-600">{emp.shift?.name ?? '—'}</TableCell>
                        <TableCell className="text-right text-sm font-medium text-slate-700">{formatLKR(Number(emp.basic_salary))}</TableCell>
                        <TableCell>
                          <Badge variant="outline" className={statusColors[emp.employment_status] ?? statusColors.active}>
                            {emp.employment_status}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center justify-end gap-1 opacity-60 transition-opacity group-hover:opacity-100">
                            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => handleView(emp)}>
                              <Eye className="h-4 w-4 text-slate-500" />
                            </Button>
                            {canManage && (
                              <>
                                <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => handleEdit(emp)}>
                                  <Pencil className="h-4 w-4 text-slate-500" />
                                </Button>
                                {emp.employment_status === 'active' && (
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 hover:bg-red-50"
                                    onClick={() => setDeactivateTarget(emp)}
                                  >
                                    <UserX className="h-4 w-4 text-red-500" />
                                  </Button>
                                )}
                              </>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Dialogs */}
      {canManage && (
        <EmployeeFormDialog
          open={formOpen}
          onOpenChange={setFormOpen}
          employee={editingEmployee}
          onSaved={loadEmployees}
        />
      )}

      <EmployeeViewDialog
        open={viewOpen}
        onOpenChange={setViewOpen}
        employee={viewingEmployee}
      />

      <AlertDialog open={!!deactivateTarget} onOpenChange={(open) => !open && setDeactivateTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Deactivate employee?</AlertDialogTitle>
            <AlertDialogDescription>
              {deactivateTarget?.full_name} will be marked as inactive. They will no longer appear in active reports.
              This action is audit-logged and can be reversed by editing their status.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deactivating}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDeactivate}
              disabled={deactivating}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deactivating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Deactivate
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
