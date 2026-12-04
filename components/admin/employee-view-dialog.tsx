'use client';

import { EmployeeWithRelations } from '@/lib/types';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Mail, Phone, MapPin, Calendar, Briefcase, Banknote, CreditCard, AlertCircle, IdCard } from 'lucide-react';

interface EmployeeViewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employee: EmployeeWithRelations | null;
}

const statusColors: Record<string, string> = {
  active: 'bg-green-100 text-green-700 border-green-200',
  inactive: 'bg-slate-100 text-slate-600 border-slate-200',
  terminated: 'bg-red-100 text-red-700 border-red-200',
  resigned: 'bg-amber-100 text-amber-700 border-amber-200',
};

const typeLabels: Record<string, string> = {
  permanent: 'Permanent',
  contract: 'Contract',
  probation: 'Probation',
  intern: 'Intern',
};

function DetailRow({ icon: Icon, label, value }: { icon: any; label: string; value: string | null | undefined }) {
  return (
    <div className="flex items-start gap-3 py-2">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
        <Icon className="h-4 w-4" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-xs text-slate-500">{label}</p>
        <p className="text-sm font-medium text-slate-800 truncate">{value || '—'}</p>
      </div>
    </div>
  );
}

export function EmployeeViewDialog({ open, onOpenChange, employee }: EmployeeViewDialogProps) {
  if (!employee) return null;
  const initials = employee.full_name.split(' ').map((n) => n[0]).slice(0, 2).join('').toUpperCase();
  const formatLKR = (v: number) => new Intl.NumberFormat('en-LK', { style: 'currency', currency: 'LKR', maximumFractionDigits: 0 }).format(v);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto scrollbar-thin">
        <DialogHeader>
          <DialogTitle>Employee Profile</DialogTitle>
        </DialogHeader>

        <div className="flex items-center gap-4">
          <Avatar className="h-16 w-16 border-2 border-slate-200">
            <AvatarFallback className="bg-primary text-lg font-bold text-white">{initials}</AvatarFallback>
          </Avatar>
          <div className="flex-1">
            <h3 className="text-lg font-bold text-slate-900">{employee.full_name}</h3>
            <p className="text-sm text-slate-500">{employee.employee_code}</p>
            <div className="mt-1.5 flex flex-wrap gap-2">
              <Badge variant="outline" className={statusColors[employee.employment_status] ?? statusColors.active}>
                {employee.employment_status}
              </Badge>
              <Badge variant="secondary">{typeLabels[employee.employment_type]}</Badge>
              {employee.designation && (
                <Badge variant="outline">{employee.designation.name}</Badge>
              )}
            </div>
          </div>
        </div>

        <Separator />

        <div className="grid grid-cols-1 gap-x-6 gap-y-1 md:grid-cols-2">
          <div>
            <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Personal</h4>
            <DetailRow icon={IdCard} label="NIC Number" value={employee.nic_number} />
            <DetailRow icon={Calendar} label="Date of Birth" value={employee.date_of_birth} />
            <DetailRow icon={Phone} label="Phone" value={employee.phone} />
            <DetailRow icon={AlertCircle} label="Emergency Contact" value={employee.emergency_contact} />
            <DetailRow icon={MapPin} label="Address" value={employee.address} />
          </div>
          <div>
            <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Employment</h4>
            <DetailRow icon={Briefcase} label="Department" value={employee.department?.name} />
            <DetailRow icon={Briefcase} label="Designation" value={employee.designation?.name} />
            <DetailRow icon={Calendar} label="Date of Joining" value={employee.date_of_joining} />
            <DetailRow icon={Briefcase} label="Shift" value={employee.shift?.name} />
            <DetailRow icon={Banknote} label="Basic Salary" value={formatLKR(Number(employee.basic_salary))} />
          </div>
        </div>

        <Separator />

        <div>
          <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Statutory &amp; Banking</h4>
          <div className="grid grid-cols-1 gap-x-6 gap-y-1 md:grid-cols-2">
            <DetailRow icon={IdCard} label="EPF Number" value={employee.epf_number} />
            <DetailRow icon={IdCard} label="ETF Number" value={employee.etf_number} />
            <DetailRow icon={CreditCard} label="Bank Name" value={employee.bank_name} />
            <DetailRow icon={CreditCard} label="Account Number" value={employee.bank_account_number} />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
