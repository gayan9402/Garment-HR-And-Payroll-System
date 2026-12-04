'use client';

import { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase/client';
import { Employee, Department, Designation, Shift, Branch } from '@/lib/types';
import { useAuth } from '@/lib/auth-context';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loader2 } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';

interface EmployeeFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employee?: Employee | null;
  onSaved: () => void;
}

interface FormState {
  full_name: string;
  employee_code: string;
  nic_number: string;
  date_of_birth: string;
  gender: string;
  phone: string;
  address: string;
  emergency_contact: string;
  date_of_joining: string;
  department_id: string;
  designation_id: string;
  shift_id: string;
  branch_id: string;
  employment_type: string;
  basic_salary: string;
  epf_number: string;
  etf_number: string;
  bank_name: string;
  bank_account_number: string;
  employment_status: string;
}

const emptyForm: FormState = {
  full_name: '',
  employee_code: '',
  nic_number: '',
  date_of_birth: '',
  gender: 'male',
  phone: '',
  address: '',
  emergency_contact: '',
  date_of_joining: new Date().toISOString().split('T')[0],
  department_id: '',
  designation_id: '',
  shift_id: '',
  branch_id: '',
  employment_type: 'permanent',
  basic_salary: '30000',
  epf_number: '',
  etf_number: '',
  bank_name: '',
  bank_account_number: '',
  employment_status: 'active',
};

export function EmployeeFormDialog({ open, onOpenChange, employee, onSaved }: EmployeeFormDialogProps) {
  const { profile } = useAuth();
  const { toast } = useToast();
  const [form, setForm] = useState<FormState>(emptyForm);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [designations, setDesignations] = useState<Designation[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);

  const isEdit = !!employee;
  const orgId = profile?.organization_id;

  useEffect(() => {
    if (!orgId) return;
    (async () => {
      const [deptRes, desigRes, shiftRes, branchRes] = await Promise.all([
        supabase.from('departments').select('*').eq('organization_id', orgId).eq('is_active', true).order('name'),
        supabase.from('designations').select('*').eq('organization_id', orgId).eq('is_active', true).order('name'),
        supabase.from('shifts').select('*').eq('organization_id', orgId).eq('is_active', true).order('name'),
        supabase.from('branches').select('*').eq('organization_id', orgId).eq('is_active', true).order('name'),
      ]);
      setDepartments(deptRes.data as Department[] ?? []);
      setDesignations(desigRes.data as Designation[] ?? []);
      setShifts(shiftRes.data as Shift[] ?? []);
      setBranches(branchRes.data as Branch[] ?? []);
    })();
  }, [orgId]);

  useEffect(() => {
    if (employee) {
      setForm({
        full_name: employee.full_name,
        employee_code: employee.employee_code,
        nic_number: employee.nic_number ?? '',
        date_of_birth: employee.date_of_birth ?? '',
        gender: employee.gender ?? 'male',
        phone: employee.phone ?? '',
        address: employee.address ?? '',
        emergency_contact: employee.emergency_contact ?? '',
        date_of_joining: employee.date_of_joining,
        department_id: employee.department_id ?? '',
        designation_id: employee.designation_id ?? '',
        shift_id: employee.shift_id ?? '',
        branch_id: employee.branch_id ?? '',
        employment_type: employee.employment_type,
        basic_salary: String(employee.basic_salary),
        epf_number: employee.epf_number ?? '',
        etf_number: employee.etf_number ?? '',
        bank_name: employee.bank_name ?? '',
        bank_account_number: employee.bank_account_number ?? '',
        employment_status: employee.employment_status,
      });
    } else {
      setForm(emptyForm);
    }
    setError(null);
  }, [employee, open]);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!form.full_name.trim() || !form.employee_code.trim() || !orgId) {
      setError('Full name and employee code are required.');
      return;
    }

    setLoading(true);
    try {
      const payload = {
        organization_id: orgId,
        branch_id: form.branch_id || null,
        department_id: form.department_id || null,
        designation_id: form.designation_id || null,
        shift_id: form.shift_id || null,
        employee_code: form.employee_code.trim(),
        full_name: form.full_name.trim(),
        nic_number: form.nic_number.trim() || null,
        date_of_birth: form.date_of_birth || null,
        gender: form.gender || null,
        phone: form.phone.trim() || null,
        address: form.address.trim() || null,
        emergency_contact: form.emergency_contact.trim() || null,
        date_of_joining: form.date_of_joining,
        employment_type: form.employment_type,
        basic_salary: parseFloat(form.basic_salary) || 0,
        epf_number: form.epf_number.trim() || null,
        etf_number: form.etf_number.trim() || null,
        bank_name: form.bank_name.trim() || null,
        bank_account_number: form.bank_account_number.trim() || null,
        employment_status: form.employment_status,
      };

      if (isEdit && employee) {
        const { data: prevRow } = await supabase
          .from('employees')
          .select('*')
          .eq('id', employee.id)
          .maybeSingle();

        const { error: updateErr } = await supabase
          .from('employees')
          .update(payload)
          .eq('id', employee.id);
        if (updateErr) throw updateErr;

        await supabase.rpc('write_audit_log', {
          p_action: 'update',
          p_record_type: 'employee',
          p_record_id: employee.id,
          p_previous_values: prevRow ?? null,
          p_new_values: payload,
        });

        toast({ title: 'Employee updated', description: `${payload.full_name} has been updated.` });
      } else {
        const { data: inserted, error: insertErr } = await supabase
          .from('employees')
          .insert(payload)
          .select()
          .maybeSingle();
        if (insertErr) throw insertErr;

        if (inserted) {
          await supabase.rpc('write_audit_log', {
            p_action: 'create',
            p_record_type: 'employee',
            p_record_id: inserted.id,
            p_new_values: payload,
          });
        }

        toast({ title: 'Employee added', description: `${payload.full_name} has been added.` });
      }

      onSaved();
      onOpenChange(false);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto scrollbar-thin">
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Edit Employee' : 'Add New Employee'}</DialogTitle>
          <DialogDescription>
            {isEdit ? 'Update employee details. Changes are audit-logged.' : 'Register a new employee in the system.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5 col-span-2">
              <Label htmlFor="full_name">Full Name *</Label>
              <Input id="full_name" value={form.full_name} onChange={(e) => update('full_name', e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="employee_code">Employee Code *</Label>
              <Input id="employee_code" value={form.employee_code} onChange={(e) => update('employee_code', e.target.value)} placeholder="EMP-0016" required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="nic_number">NIC Number</Label>
              <Input id="nic_number" value={form.nic_number} onChange={(e) => update('nic_number', e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="date_of_birth">Date of Birth</Label>
              <Input id="date_of_birth" type="date" value={form.date_of_birth} onChange={(e) => update('date_of_birth', e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="gender">Gender</Label>
              <Select value={form.gender} onValueChange={(v) => update('gender', v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="male">Male</SelectItem>
                  <SelectItem value="female">Female</SelectItem>
                  <SelectItem value="other">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="phone">Phone</Label>
              <Input id="phone" value={form.phone} onChange={(e) => update('phone', e.target.value)} placeholder="+94 77 123 4567" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="emergency_contact">Emergency Contact</Label>
              <Input id="emergency_contact" value={form.emergency_contact} onChange={(e) => update('emergency_contact', e.target.value)} />
            </div>
            <div className="space-y-1.5 col-span-2">
              <Label htmlFor="address">Address</Label>
              <Input id="address" value={form.address} onChange={(e) => update('address', e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="date_of_joining">Date of Joining</Label>
              <Input id="date_of_joining" type="date" value={form.date_of_joining} onChange={(e) => update('date_of_joining', e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="employment_type">Employment Type</Label>
              <Select value={form.employment_type} onValueChange={(v) => update('employment_type', v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="permanent">Permanent</SelectItem>
                  <SelectItem value="contract">Contract</SelectItem>
                  <SelectItem value="probation">Probation</SelectItem>
                  <SelectItem value="intern">Intern</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="employment_status">Employment Status</Label>
              <Select value={form.employment_status} onValueChange={(v) => update('employment_status', v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="inactive">Inactive</SelectItem>
                  <SelectItem value="terminated">Terminated</SelectItem>
                  <SelectItem value="resigned">Resigned</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="basic_salary">Basic Salary (LKR)</Label>
              <Input id="basic_salary" type="number" min="0" value={form.basic_salary} onChange={(e) => update('basic_salary', e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="branch_id">Branch</Label>
              <Select value={form.branch_id} onValueChange={(v) => update('branch_id', v)}>
                <SelectTrigger><SelectValue placeholder="Select branch" /></SelectTrigger>
                <SelectContent>
                  {branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="department_id">Department</Label>
              <Select value={form.department_id} onValueChange={(v) => update('department_id', v)}>
                <SelectTrigger><SelectValue placeholder="Select department" /></SelectTrigger>
                <SelectContent>
                  {departments.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="designation_id">Designation</Label>
              <Select value={form.designation_id} onValueChange={(v) => update('designation_id', v)}>
                <SelectTrigger><SelectValue placeholder="Select designation" /></SelectTrigger>
                <SelectContent>
                  {designations.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="shift_id">Shift</Label>
              <Select value={form.shift_id} onValueChange={(v) => update('shift_id', v)}>
                <SelectTrigger><SelectValue placeholder="Select shift" /></SelectTrigger>
                <SelectContent>
                  {shifts.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="epf_number">EPF Number</Label>
              <Input id="epf_number" value={form.epf_number} onChange={(e) => update('epf_number', e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="etf_number">ETF Number</Label>
              <Input id="etf_number" value={form.etf_number} onChange={(e) => update('etf_number', e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bank_name">Bank Name</Label>
              <Input id="bank_name" value={form.bank_name} onChange={(e) => update('bank_name', e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bank_account_number">Bank Account No.</Label>
              <Input id="bank_account_number" value={form.bank_account_number} onChange={(e) => update('bank_account_number', e.target.value)} />
            </div>
          </div>

          {error && (
            <div className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>
              Cancel
            </Button>
            <Button type="submit" disabled={loading}>
              {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {isEdit ? 'Save Changes' : 'Add Employee'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
