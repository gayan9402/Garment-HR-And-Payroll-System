'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase/client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Users,
  UserCheck,
  UserX,
  Clock4,
  CalendarOff,
  Briefcase,
  TrendingUp,
  Banknote,
  type LucideIcon,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';

interface MetricCardProps {
  title: string;
  value: string | number;
  icon: LucideIcon;
  accent: string;
  subtitle?: string;
}

function MetricCard({ title, value, icon: Icon, accent, subtitle }: MetricCardProps) {
  return (
    <Card className="border-slate-200 shadow-sm transition-shadow hover:shadow-md">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium text-slate-600">{title}</CardTitle>
        <div className={`flex h-9 w-9 items-center justify-center rounded-lg ${accent}`}>
          <Icon className="h-4.5 w-4.5" />
        </div>
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-bold text-slate-900">{value}</div>
        {subtitle && <p className="mt-1 text-xs text-slate-500">{subtitle}</p>}
      </CardContent>
    </Card>
  );
}

interface DashboardData {
  totalEmployees: number;
  activeEmployees: number;
  departments: { name: string; count: number }[];
  employmentTypes: { type: string; count: number }[];
  totalMonthlyPayroll: number;
  avgSalary: number;
  shifts: { name: string; count: number }[];
}

const PIE_COLORS = ['#3b82f6', '#22c55e', '#f59e0b', '#ef4444'];

export default function DashboardPage() {
  const { profile } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!profile?.organization_id) return;
    let active = true;
    (async () => {
      try {
        const orgId = profile.organization_id!;

        const { data: employees, error: empErr } = await supabase
          .from('employees')
          .select('id, employment_status, employment_type, basic_salary, department_id, shift_id, department:departments(name), shift:shifts(name)')
          .eq('organization_id', orgId);
        if (empErr) throw empErr;

        const { data: departments, error: deptErr } = await supabase
          .from('departments')
          .select('id, name')
          .eq('organization_id', orgId)
          .eq('is_active', true);
        if (deptErr) throw deptErr;

        const activeEmployees = (employees ?? []).filter((e) => e.employment_status === 'active');
        const totalMonthlyPayroll = activeEmployees.reduce((sum, e) => sum + Number(e.basic_salary), 0);
        const avgSalary = activeEmployees.length > 0 ? totalMonthlyPayroll / activeEmployees.length : 0;

        const deptCounts = (departments ?? []).map((d) => ({
          name: d.name,
          count: (employees ?? []).filter((e) => e.department_id === d.id).length,
        }));

        const typeMap = new Map<string, number>();
        (employees ?? []).forEach((e) => {
          const t = e.employment_type;
          typeMap.set(t, (typeMap.get(t) ?? 0) + 1);
        });
        const employmentTypes = Array.from(typeMap.entries()).map(([type, count]) => ({ type, count }));

        const shiftMap = new Map<string, number>();
        (employees ?? []).forEach((e) => {
          const s = (e as any).shift?.name;
          if (s) shiftMap.set(s, (shiftMap.get(s) ?? 0) + 1);
        });
        const shifts = Array.from(shiftMap.entries()).map(([name, count]) => ({ name, count }));

        if (!active) return;
        setData({
          totalEmployees: employees?.length ?? 0,
          activeEmployees: activeEmployees.length,
          departments: deptCounts,
          employmentTypes,
          totalMonthlyPayroll,
          avgSalary,
          shifts,
        });
      } catch (err: any) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [profile?.organization_id]);

  function formatLKR(value: number) {
    return new Intl.NumberFormat('en-LK', { style: 'currency', currency: 'LKR', maximumFractionDigits: 0 }).format(value);
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {[...Array(4)].map((_, i) => (
            <Skeleton key={i} className="h-32 w-full rounded-xl" />
          ))}
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-80 w-full rounded-xl" />
          <Skeleton className="h-80 w-full rounded-xl" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <Card className="border-destructive/30">
        <CardContent className="pt-6">
          <p className="text-sm text-destructive">Failed to load dashboard data: {error}</p>
        </CardContent>
      </Card>
    );
  }

  if (!data) return null;

  return (
    <div className="space-y-6">
      {/* Metric cards */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          title="Total Employees"
          value={data.totalEmployees}
          icon={Users}
          accent="bg-blue-50 text-blue-600"
          subtitle={`${data.activeEmployees} active`}
        />
        <MetricCard
          title="Departments"
          value={data.departments.length}
          icon={Briefcase}
          accent="bg-green-50 text-green-600"
          subtitle="Across 1 branch"
        />
        <MetricCard
          title="Monthly Payroll"
          value={formatLKR(data.totalMonthlyPayroll)}
          icon={Banknote}
          accent="bg-amber-50 text-amber-600"
          subtitle="Gross basic salaries"
        />
        <MetricCard
          title="Average Salary"
          value={formatLKR(Math.round(data.avgSalary))}
          icon={TrendingUp}
          accent="bg-purple-50 text-purple-600"
          subtitle="Per active employee"
        />
      </div>

      {/* Attendance status placeholders (Phase 2) */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <MetricCard title="Present Today" value="—" icon={UserCheck} accent="bg-green-50 text-green-600" subtitle="Available after Phase 2" />
        <MetricCard title="Absent Today" value="—" icon={UserX} accent="bg-red-50 text-red-600" subtitle="Available after Phase 2" />
        <MetricCard title="Late Arrivals" value="—" icon={Clock4} accent="bg-orange-50 text-orange-600" subtitle="Available after Phase 2" />
        <MetricCard title="On Leave" value="—" icon={CalendarOff} accent="bg-blue-50 text-blue-600" subtitle="Available after Phase 2" />
      </div>

      {/* Charts */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="border-slate-200 shadow-sm">
          <CardHeader>
            <CardTitle className="text-base">Employees by Department</CardTitle>
            <CardDescription>Headcount distribution across departments</CardDescription>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={data.departments} margin={{ top: 10, right: 10, left: -15, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip
                  contentStyle={{ borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 13 }}
                  cursor={{ fill: '#f1f5f9' }}
                />
                <Bar dataKey="count" name="Employees" fill="#3b82f6" radius={[6, 6, 0, 0]} barSize={50} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-sm">
          <CardHeader>
            <CardTitle className="text-base">Employment Type Distribution</CardTitle>
            <CardDescription>Breakdown of employment contracts</CardDescription>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={300}>
              <PieChart>
                <Pie
                  data={data.employmentTypes}
                  dataKey="count"
                  nameKey="type"
                  cx="50%"
                  cy="50%"
                  outerRadius={100}
                  innerRadius={55}
                  paddingAngle={3}
                >
                  {data.employmentTypes.map((_, index) => (
                    <Cell key={index} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 13 }} />
                <Legend wrapperStyle={{ fontSize: 13, textTransform: 'capitalize' }} />
              </PieChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Shift distribution */}
      <Card className="border-slate-200 shadow-sm">
        <CardHeader>
          <CardTitle className="text-base">Shift Assignments</CardTitle>
          <CardDescription>Employees grouped by assigned shift</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-4">
            {data.shifts.map((s) => (
              <div key={s.name} className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Clock4 className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-800">{s.name}</p>
                  <p className="text-xs text-slate-500">{s.count} employees</p>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Phase notice */}
      <Card className="border-blue-200 bg-blue-50/50">
        <CardContent className="flex items-start gap-3 pt-6">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-100 text-blue-600">
            <Briefcase className="h-4 w-4" />
          </div>
          <div className="text-sm">
            <p className="font-semibold text-blue-900">Phase 1 complete — Foundation &amp; Employee Management</p>
            <p className="mt-1 text-blue-700">
              Attendance tracking (GPS + QR), overtime, leave, and payroll modules will be added in upcoming phases.
              The attendance metrics above will populate once Phase 2 is deployed.
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
