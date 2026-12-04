'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase/client';
import { AttendanceRecord, EmployeeWithRelations } from '@/lib/types';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import Link from 'next/link';
import { Clock, QrCode, CalendarCheck, TrendingUp, LogIn, LogOut, MapPin } from 'lucide-react';

const statusConfig: Record<string, { label: string; class: string }> = {
  present: { label: 'Present', class: 'bg-green-100 text-green-700 border-green-200' },
  late: { label: 'Late', class: 'bg-orange-100 text-orange-700 border-orange-200' },
  absent: { label: 'Absent', class: 'bg-red-100 text-red-700 border-red-200' },
  early_departure: { label: 'Early Departure', class: 'bg-amber-100 text-amber-700 border-amber-200' },
  incomplete: { label: 'Incomplete', class: 'bg-slate-100 text-slate-600 border-slate-200' },
  on_leave: { label: 'On Leave', class: 'bg-blue-100 text-blue-700 border-blue-200' },
};

function formatTime(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

function formatDate(d: Date) {
  return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

export default function PortalHomePage() {
  const { profile } = useAuth();
  const [employee, setEmployee] = useState<EmployeeWithRelations | null>(null);
  const [todayRecord, setTodayRecord] = useState<AttendanceRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [currentTime, setCurrentTime] = useState('');

  useEffect(() => {
    const update = () => setCurrentTime(new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!profile?.employee_id) {
      setLoading(false);
      return;
    }
    let active = true;
    (async () => {
      try {
        const { data: emp } = await supabase
          .from('employees')
          .select(`*, department:departments(name), designation:designations(name), shift:shifts(name, start_time, end_time)`)
          .eq('id', profile.employee_id)
          .maybeSingle();
        if (!active) return;
        setEmployee(emp as EmployeeWithRelations);

        const today = new Date().toISOString().split('T')[0];
        const { data: rec } = await supabase
          .from('attendance_records')
          .select('*')
          .eq('employee_id', profile.employee_id)
          .eq('attendance_date', today)
          .maybeSingle();
        if (!active) return;
        setTodayRecord(rec as AttendanceRecord | null);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [profile?.employee_id]);

  const initials = employee?.full_name?.split(' ').map((n) => n[0]).slice(0, 2).join('').toUpperCase() ?? '?';
  const today = new Date();
  const checkedIn = !!todayRecord?.check_in_at;
  const checkedOut = !!todayRecord?.check_out_at;

  if (loading) {
    return (
      <div className="space-y-4 p-5 pt-8">
        <Skeleton className="h-32 w-full rounded-2xl" />
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-48 w-full rounded-xl" />
      </div>
    );
  }

  if (!employee) {
    return (
      <div className="p-5 pt-8">
        <Card className="border-amber-200 bg-amber-50">
          <CardContent className="pt-6 text-center">
            <p className="text-sm font-medium text-amber-800">Your account is not linked to an employee record.</p>
            <p className="mt-1 text-xs text-amber-600">Please contact your HR administrator.</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-5 p-5 pt-8">
      {/* Greeting card */}
      <div className="rounded-2xl bg-gradient-to-br from-primary to-blue-700 p-5 text-white shadow-lg shadow-primary/20">
        <div className="flex items-center gap-3">
          <Avatar className="h-12 w-12 border-2 border-white/30">
            <AvatarFallback className="bg-white/20 text-sm font-bold text-white">{initials}</AvatarFallback>
          </Avatar>
          <div className="flex-1 min-w-0">
            <p className="text-sm text-blue-100">Welcome back</p>
            <p className="truncate text-lg font-bold">{employee.full_name}</p>
          </div>
        </div>
        <div className="mt-4 flex items-center justify-between">
          <div>
            <p className="text-xs text-blue-100">{formatDate(today)}</p>
            <p className="text-2xl font-bold tabular-nums">{currentTime}</p>
          </div>
          <div className="text-right">
            <p className="text-xs text-blue-100">{employee.employee_code}</p>
            <p className="text-xs text-blue-100">{employee.department?.name ?? '—'}</p>
          </div>
        </div>
      </div>

      {/* Today's status */}
      <Card className="border-slate-200 shadow-sm">
        <CardContent className="pt-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-700">Today's Attendance</h2>
            {todayRecord && (
              <Badge variant="outline" className={statusConfig[todayRecord.status]?.class ?? statusConfig.present.class}>
                {statusConfig[todayRecord.status]?.label ?? todayRecord.status}
              </Badge>
            )}
            {!todayRecord && (
              <Badge variant="outline" className="bg-slate-100 text-slate-500 border-slate-200">Not checked in</Badge>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3">
              <div className="flex items-center gap-2 text-slate-500">
                <LogIn className="h-4 w-4" />
                <span className="text-xs">Check-in</span>
              </div>
              <p className="mt-1 text-lg font-bold text-slate-800">{formatTime(todayRecord?.check_in_at ?? null)}</p>
              {todayRecord?.check_in_distance_meters != null && (
                <p className="text-[11px] text-slate-400 flex items-center gap-1">
                  <MapPin className="h-3 w-3" />
                  {Math.round(todayRecord.check_in_distance_meters)}m from factory
                </p>
              )}
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3">
              <div className="flex items-center gap-2 text-slate-500">
                <LogOut className="h-4 w-4" />
                <span className="text-xs">Check-out</span>
              </div>
              <p className="mt-1 text-lg font-bold text-slate-800">{formatTime(todayRecord?.check_out_at ?? null)}</p>
              {todayRecord && todayRecord.working_hours > 0 && (
                <p className="text-[11px] text-slate-400">{todayRecord.working_hours}h worked</p>
              )}
            </div>
          </div>
          {todayRecord && todayRecord.late_minutes > 0 && (
            <p className="mt-2 text-xs text-orange-600">{todayRecord.late_minutes} min late</p>
          )}
          {todayRecord && todayRecord.overtime_hours > 0 && (
            <p className="mt-1 text-xs text-purple-600">{todayRecord.overtime_hours}h overtime</p>
          )}
        </CardContent>
      </Card>

      {/* Quick actions */}
      <div className="grid grid-cols-2 gap-3">
        <Link href="/portal/check-in">
          <Button variant="outline" className="h-auto w-full flex-col gap-2 py-4">
            <Clock className="h-6 w-6 text-primary" />
            <span className="text-sm font-semibold">{checkedIn ? 'Check-out' : 'Check-in'}</span>
            <span className="text-[11px] text-slate-500">GPS attendance</span>
          </Button>
        </Link>
        <Link href="/portal/qr">
          <Button variant="outline" className="h-auto w-full flex-col gap-2 py-4">
            <QrCode className="h-6 w-6 text-primary" />
            <span className="text-sm font-semibold">QR Attendance</span>
            <span className="text-[11px] text-slate-500">Scan factory QR</span>
          </Button>
        </Link>
      </div>

      {/* Shift info */}
      {employee.shift && (
        <Card className="border-slate-200 shadow-sm">
          <CardContent className="pt-5">
            <h2 className="mb-3 text-sm font-semibold text-slate-700">Your Shift</h2>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Clock className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-800">{employee.shift.name}</p>
                  <p className="text-xs text-slate-500">
                    {employee.shift.start_time?.slice(0, 5) ?? '—'} — {employee.shift.end_time?.slice(0, 5) ?? '—'}
                  </p>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Link to history */}
      <Link href="/portal/history" className="block">
        <Card className="border-slate-200 shadow-sm transition-shadow hover:shadow-md">
          <CardContent className="flex items-center justify-between pt-5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-green-50 text-green-600">
                <CalendarCheck className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-800">Attendance History</p>
                <p className="text-xs text-slate-500">View your past records</p>
              </div>
            </div>
            <TrendingUp className="h-5 w-5 text-slate-300" />
          </CardContent>
        </Card>
      </Link>
    </div>
  );
}
