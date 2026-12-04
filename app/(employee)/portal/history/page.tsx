'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase/client';
import { AttendanceRecord } from '@/lib/types';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { CalendarDays, Clock } from 'lucide-react';

const statusConfig: Record<string, { label: string; class: string }> = {
  present: { label: 'Present', class: 'bg-green-100 text-green-700 border-green-200' },
  late: { label: 'Late', class: 'bg-orange-100 text-orange-700 border-orange-200' },
  absent: { label: 'Absent', class: 'bg-red-100 text-red-700 border-red-200' },
  early_departure: { label: 'Early Departure', class: 'bg-amber-100 text-amber-700 border-amber-200' },
  incomplete: { label: 'Incomplete', class: 'bg-slate-100 text-slate-600 border-slate-200' },
  on_leave: { label: 'On Leave', class: 'bg-blue-100 text-blue-700 border-blue-200' },
};

const methodLabels: Record<string, string> = {
  gps: 'GPS',
  qr: 'QR',
  manual: 'Manual',
  offline: 'Offline',
};

function formatTime(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

function formatDate(iso: string) {
  return new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

export default function AttendanceHistoryPage() {
  const { profile } = useAuth();
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!profile?.employee_id) {
      setLoading(false);
      return;
    }
    let active = true;
    (async () => {
      try {
        const { data, error: err } = await supabase
          .from('attendance_records')
          .select('*')
          .eq('employee_id', profile.employee_id!)
          .order('attendance_date', { ascending: false })
          .limit(60);
        if (err) throw err;
        if (!active) return;
        setRecords((data as AttendanceRecord[]) ?? []);
      } catch (err: any) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [profile?.employee_id]);

  const presentDays = records.filter((r) => r.status === 'present' || r.status === 'late' || r.status === 'early_departure').length;
  const lateDays = records.filter((r) => r.status === 'late').length;
  const totalHours = records.reduce((sum, r) => sum + Number(r.working_hours), 0);
  const totalOvertime = records.reduce((sum, r) => sum + Number(r.overtime_hours), 0);

  if (loading) {
    return (
      <div className="space-y-3 p-5 pt-8">
        <Skeleton className="h-8 w-48" />
        {[...Array(6)].map((_, i) => <Skeleton key={i} className="h-20 w-full rounded-xl" />)}
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-5 pt-8">
        <Card className="border-destructive/30">
          <CardContent className="pt-6 text-sm text-destructive">Failed to load history: {error}</CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-4 p-5 pt-8">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Attendance History</h1>
        <p className="text-sm text-slate-500">Your recent attendance records</p>
      </div>

      {/* Summary stats */}
      <div className="grid grid-cols-2 gap-3">
        <Card className="border-slate-200 shadow-sm">
          <CardContent className="pt-4 pb-4 text-center">
            <CalendarDays className="mx-auto h-5 w-5 text-primary" />
            <p className="mt-1 text-xl font-bold text-slate-800">{presentDays}</p>
            <p className="text-[11px] text-slate-500">Days present</p>
          </CardContent>
        </Card>
        <Card className="border-slate-200 shadow-sm">
          <CardContent className="pt-4 pb-4 text-center">
            <Clock className="mx-auto h-5 w-5 text-orange-500" />
            <p className="mt-1 text-xl font-bold text-slate-800">{lateDays}</p>
            <p className="text-[11px] text-slate-500">Late arrivals</p>
          </CardContent>
        </Card>
        <Card className="border-slate-200 shadow-sm">
          <CardContent className="pt-4 pb-4 text-center">
            <Clock className="mx-auto h-5 w-5 text-blue-500" />
            <p className="mt-1 text-xl font-bold text-slate-800">{totalHours.toFixed(1)}h</p>
            <p className="text-[11px] text-slate-500">Total hours</p>
          </CardContent>
        </Card>
        <Card className="border-slate-200 shadow-sm">
          <CardContent className="pt-4 pb-4 text-center">
            <Clock className="mx-auto h-5 w-5 text-purple-500" />
            <p className="mt-1 text-xl font-bold text-slate-800">{totalOvertime.toFixed(1)}h</p>
            <p className="text-[11px] text-slate-500">Overtime hours</p>
          </CardContent>
        </Card>
      </div>

      {/* Records list */}
      {records.length === 0 ? (
        <Card className="border-slate-200">
          <CardContent className="py-12 text-center">
            <CalendarDays className="mx-auto h-10 w-10 text-slate-300" />
            <p className="mt-3 text-sm font-medium text-slate-600">No attendance records yet</p>
            <p className="text-xs text-slate-500">Your check-ins will appear here.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {records.map((rec) => (
            <Card key={rec.id} className="border-slate-200 shadow-sm">
              <CardContent className="flex items-center justify-between pt-4 pb-4">
                <div>
                  <p className="text-sm font-semibold text-slate-800">{formatDate(rec.attendance_date)}</p>
                  <p className="text-xs text-slate-500">
                    In {formatTime(rec.check_in_at)} · Out {formatTime(rec.check_out_at)} · {methodLabels[rec.method] ?? rec.method}
                  </p>
                  {rec.late_minutes > 0 && <p className="text-[11px] text-orange-600">{rec.late_minutes} min late</p>}
                  {rec.overtime_hours > 0 && <p className="text-[11px] text-purple-600">{rec.overtime_hours}h overtime</p>}
                </div>
                <div className="text-right">
                  <Badge variant="outline" className={statusConfig[rec.status]?.class ?? statusConfig.present.class}>
                    {statusConfig[rec.status]?.label ?? rec.status}
                  </Badge>
                  {rec.working_hours > 0 && <p className="mt-1 text-xs font-medium text-slate-600">{rec.working_hours}h</p>}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
