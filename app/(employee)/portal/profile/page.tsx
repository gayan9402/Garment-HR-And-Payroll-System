'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase/client';
import { EmployeeWithRelations } from '@/lib/types';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Separator } from '@/components/ui/separator';
import { IdCard, Phone, Calendar, Briefcase, Banknote, MapPin, Clock } from 'lucide-react';

export default function ProfilePage() {
  const { profile, signOut } = useAuth();
  const router = useRouter();
  const [employee, setEmployee] = useState<EmployeeWithRelations | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!profile?.employee_id) {
      setLoading(false);
      return;
    }
    (async () => {
      const { data } = await supabase
        .from('employees')
        .select(`*, department:departments(name), designation:designations(name), shift:shifts(name, start_time, end_time), branch:branches(name)`)
        .eq('id', profile.employee_id!)
        .maybeSingle();
      setEmployee(data as EmployeeWithRelations);
      setLoading(false);
    })();
  }, [profile?.employee_id]);

  async function handleSignOut() {
    await signOut();
    router.replace('/login');
  }

  if (loading) {
    return (
      <div className="space-y-3 p-5 pt-8">
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  const initials = employee?.full_name?.split(' ').map((n) => n[0]).slice(0, 2).join('').toUpperCase() ?? '?';

  return (
    <div className="space-y-4 p-5 pt-8">
      <div className="rounded-2xl bg-gradient-to-br from-primary to-blue-700 p-5 text-white shadow-lg shadow-primary/20">
        <div className="flex items-center gap-4">
          <Avatar className="h-16 w-16 border-2 border-white/30">
            <AvatarFallback className="bg-white/20 text-xl font-bold text-white">{initials}</AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <p className="truncate text-lg font-bold">{employee?.full_name ?? profile?.email}</p>
            <p className="text-sm text-blue-100">{employee?.employee_code ?? '—'}</p>
            <p className="text-xs text-blue-200">{employee?.designation?.name ?? ''}</p>
          </div>
        </div>
      </div>

      {employee ? (
        <Card className="border-slate-200 shadow-sm">
          <CardContent className="pt-5">
            <h2 className="mb-2 text-sm font-semibold text-slate-700">Details</h2>
            <div className="space-y-1">
              {[
                { icon: IdCard, label: 'NIC', value: employee.nic_number },
                { icon: Phone, label: 'Phone', value: employee.phone },
                { icon: Calendar, label: 'Joined', value: employee.date_of_joining },
                { icon: Briefcase, label: 'Department', value: employee.department?.name },
                { icon: Briefcase, label: 'Designation', value: employee.designation?.name },
                { icon: Clock, label: 'Shift', value: employee.shift ? `${employee.shift.name} (${employee.shift.start_time?.slice(0,5) ?? '—'}–${employee.shift.end_time?.slice(0,5) ?? '—'})` : null },
                { icon: Banknote, label: 'Basic Salary', value: employee.basic_salary ? `LKR ${Number(employee.basic_salary).toLocaleString()}` : null },
                { icon: MapPin, label: 'Address', value: employee.address },
              ].map((row) => (
                <div key={row.label} className="flex items-center justify-between border-b border-slate-100 py-2 last:border-0">
                  <span className="flex items-center gap-2 text-xs text-slate-500">
                    <row.icon className="h-4 w-4 text-slate-400" />
                    {row.label}
                  </span>
                  <span className="max-w-[60%] truncate text-sm font-medium text-slate-800">{row.value ?? '—'}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card className="border-amber-200 bg-amber-50">
          <CardContent className="pt-6 text-center">
            <p className="text-sm text-amber-800">Your account is not linked to an employee record. Contact HR.</p>
          </CardContent>
        </Card>
      )}

      <Button variant="outline" className="w-full text-destructive hover:bg-red-50 hover:text-red-600" onClick={handleSignOut}>
        Sign out
      </Button>
    </div>
  );
}
