'use client';

import { useEffect, useState, useCallback, useMemo } from 'react';
import { useAuth, isAdmin } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase/client';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import {
  Wallet, TrendingDown, Users, ShieldCheck, PiggyBank, CalendarOff, Printer, FileDown, Loader2, Clock,
} from 'lucide-react';
import { generatePayslipPdf, generatePayrollSummaryPdf, PayrollRow } from '@/lib/payroll-pdf';

interface DeductionLine {
  id: string;
  employee_id: string;
  leave_request_id: string;
  period_year: number;
  period_month: number;
  deduction_type: 'unpaid_leave' | 'excess_days';
  days_deducted: number;
  daily_rate: number;
  amount: number;
  description: string;
}

interface EmployeeLite {
  id: string;
  full_name: string;
  employee_code: string;
  basic_salary: number;
  department: { id: string; name: string } | null;
}

interface OvertimeEntry {
  id: string;
  employee_id: string;
  work_date: string;
  hours: number;
  hourly_rate: number;
  amount: number;
  reason: string;
}

const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function formatLKR(n: number) {
  return new Intl.NumberFormat('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}

export default function PayrollPage() {
  const { profile } = useAuth();
  const { toast } = useToast();
  const admin = isAdmin(profile?.role);

  const now = new Date();
  const [periodYear, setPeriodYear] = useState(now.getFullYear());
  const [periodMonth, setPeriodMonth] = useState(now.getMonth() + 1);

  const [employees, setEmployees] = useState<EmployeeLite[]>([]);
  const [deductions, setDeductions] = useState<DeductionLine[]>([]);
  const [overtime, setOvertime] = useState<OvertimeEntry[]>([]);
  const [epfEmployeeRate, setEpfEmployeeRate] = useState(0.08);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [payslipRow, setPayslipRow] = useState<PayrollRow | null>(null);
  const [exporting, setExporting] = useState(false);

  const loadData = useCallback(async () => {
    if (!profile?.organization_id) return;
    setLoading(true);
    try {
      const monthStart = `${periodYear}-${String(periodMonth).padStart(2, '0')}-01`;
      const monthEnd = periodMonth === 12
        ? `${periodYear + 1}-01-01`
        : `${periodYear}-${String(periodMonth + 1).padStart(2, '0')}-01`;

      const [empRes, dedRes, otRes, setRes] = await Promise.all([
        supabase
          .from('employees')
          .select('id, full_name, employee_code, basic_salary, department:departments(id, name)')
          .eq('organization_id', profile.organization_id)
          .eq('employment_status', 'active')
          .order('employee_code'),
        supabase
          .from('leave_deduction_lines')
          .select('*')
          .eq('organization_id', profile.organization_id)
          .eq('period_year', periodYear)
          .eq('period_month', periodMonth),
        supabase
          .from('overtime_hours')
          .select('id, employee_id, work_date, hours, hourly_rate, amount, reason')
          .eq('organization_id', profile.organization_id)
          .gte('work_date', monthStart)
          .lt('work_date', monthEnd),
        supabase
          .from('system_settings')
          .select('key, value')
          .eq('organization_id', profile.organization_id)
          .in('key', ['epf_employee_rate']),
      ]);
      if (empRes.error) throw empRes.error;
      if (dedRes.error) throw dedRes.error;
      if (otRes.error) throw otRes.error;

      setEmployees((empRes.data as unknown as EmployeeLite[]) ?? []);
      setDeductions((dedRes.data as DeductionLine[]) ?? []);
      setOvertime((otRes.data as OvertimeEntry[]) ?? []);
      const epfSetting = (setRes.data ?? []).find((s: { key: string }) => s.key === 'epf_employee_rate');
      if (epfSetting) setEpfEmployeeRate(Number(epfSetting.value) || 0.08);
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unknown error loading payroll');
    } finally {
      setLoading(false);
    }
  }, [profile?.organization_id, periodYear, periodMonth]);

  useEffect(() => {
    if (admin) loadData();
    else setLoading(false);
  }, [admin, loadData]);

  const dedByEmp = useMemo(() => {
    const map: Record<string, DeductionLine[]> = {};
    deductions.forEach((d) => {
      (map[d.employee_id] ||= []).push(d);
    });
    return map;
  }, [deductions]);

  const otByEmp = useMemo(() => {
    const map: Record<string, { hours: number; amount: number; entries: OvertimeEntry[] }> = {};
    overtime.forEach((ot) => {
      const slot = (map[ot.employee_id] ||= { hours: 0, amount: 0, entries: [] });
      slot.hours += Number(ot.hours);
      slot.amount += Number(ot.amount);
      slot.entries.push(ot);
    });
    return map;
  }, [overtime]);

  const rows: PayrollRow[] = useMemo(
    () =>
      employees.map((emp) => ({
        employee: { ...emp, basic_salary: Number(emp.basic_salary) },
        deductions: dedByEmp[emp.id] ?? [],
        overtime: otByEmp[emp.id] ?? null,
      })),
    [employees, dedByEmp, otByEmp]
  );

  const totals = useMemo(() => {
    const gross = rows.reduce((s, r) => s + r.employee.basic_salary, 0);
    const ot = rows.reduce((s, r) => s + (r.overtime?.amount ?? 0), 0);
    const ded = rows.reduce((s, r) => s + r.deductions.reduce((x, d) => x + Number(d.amount), 0), 0);
    const epf = (gross + ot) * epfEmployeeRate;
    return { gross, ot, ded, epf, net: gross + ot - ded - epf };
  }, [rows, epfEmployeeRate]);

  const employeesWithDeductions = rows.filter((r) => r.deductions.length > 0).length;

  function handleSummaryPdf() {
    setExporting(true);
    try {
      generatePayrollSummaryPdf(
        rows,
        periodMonth,
        periodYear,
        epfEmployeeRate,
        'StitchLine HRMS'
      );
      toast({
        title: 'Payroll summary downloaded',
        description: `${monthNames[periodMonth - 1]} ${periodYear} — ${rows.length} employee(s).`,
      });
    } catch (err) {
      toast({
        title: 'Export failed',
        description: err instanceof Error ? err.message : 'Could not generate the PDF.',
        variant: 'destructive',
      });
    } finally {
      setExporting(false);
    }
  }

  function handlePayslipPdf(row: PayrollRow) {
    try {
      generatePayslipPdf(row, periodMonth, periodYear, epfEmployeeRate);
    } catch (err) {
      toast({
        title: 'Export failed',
        description: err instanceof Error ? err.message : 'Could not generate the payslip.',
        variant: 'destructive',
      });
    }
  }

  if (!admin) {
    return (
      <div className="space-y-4">
        <h2 className="text-xl font-bold text-slate-900">Payroll</h2>
        <Card className="border-slate-200 shadow-sm">
          <CardContent className="py-10 text-center text-sm text-slate-500">
            Payroll is only visible to HR administrators.
          </CardContent>
        </Card>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-56" />
        <div className="grid gap-4 md:grid-cols-4">
          {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-24 w-full rounded-xl" />)}
        </div>
        <Skeleton className="h-96 w-full rounded-xl" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Payroll Summary</h2>
          <p className="text-sm text-slate-500">
            Leave deductions flow in automatically when leave is approved
          </p>
        </div>
        <div className="flex gap-3">
          <div className="space-y-1.5">
            <Label className="text-xs text-slate-500">Month</Label>
            <Select value={String(periodMonth)} onValueChange={(v) => setPeriodMonth(Number(v))}>
              <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
              <SelectContent>
                {monthNames.map((m, i) => (
                  <SelectItem key={m} value={String(i + 1)}>{m}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs text-slate-500">Year</Label>
            <Select value={String(periodYear)} onValueChange={(v) => setPeriodYear(Number(v))}>
              <SelectTrigger className="w-24"><SelectValue /></SelectTrigger>
              <SelectContent>
                {[now.getFullYear(), now.getFullYear() - 1].map((y) => (
                  <SelectItem key={y} value={String(y)}>{y}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-end">
            <Button onClick={handleSummaryPdf} disabled={exporting || rows.length === 0} className="gap-2">
              {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
              Download PDF
            </Button>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          Failed to load payroll: {error}
        </div>
      )}

      {/* Totals */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard label="Employees" value={String(rows.length)} icon={Users} color="text-blue-600" bg="bg-blue-50" />
        <StatCard label="Gross Salary" value={`LKR ${formatLKR(totals.gross)}`} icon={Wallet} color="text-slate-700" bg="bg-slate-100" />
        <StatCard label="Overtime Pay" value={`+LKR ${formatLKR(totals.ot)}`} icon={Clock} color="text-teal-600" bg="bg-teal-50" />
        <StatCard label={`Leave Deductions (${employeesWithDeductions} emp)`} value={`-LKR ${formatLKR(totals.ded)}`} icon={TrendingDown} color="text-red-600" bg="bg-red-50" />
        <StatCard label={`EPF (${Math.round(epfEmployeeRate * 100)}% employee)`} value={`-LKR ${formatLKR(totals.epf)}`} icon={ShieldCheck} color="text-amber-600" bg="bg-amber-50" />
        <StatCard label="Net Payable" value={`LKR ${formatLKR(totals.net)}`} icon={PiggyBank} color="text-green-600" bg="bg-green-50" />
      </div>

      {/* Per-employee table */}
      <Card className="border-slate-200 shadow-sm">
        <CardContent className="p-0">
          {rows.length === 0 ? (
            <div className="py-14 text-center">
              <Users className="mx-auto h-10 w-10 text-slate-300" />
              <p className="mt-3 text-sm text-slate-500">No active employees found</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                    <th className="px-4 py-3 font-medium">Employee</th>
                    <th className="px-4 py-3 font-medium">Department</th>
                    <th className="px-4 py-3 text-right font-medium">Basic Salary</th>
                    <th className="px-4 py-3 text-right font-medium">Overtime</th>
                    <th className="px-4 py-3 text-right font-medium">Leave Deductions</th>
                    <th className="px-4 py-3 text-right font-medium">EPF ({Math.round(epfEmployeeRate * 100)}%)</th>
                    <th className="px-4 py-3 text-right font-medium">Net Pay</th>
                    <th className="px-4 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((r) => {
                    const ded = r.deductions.reduce((s, d) => s + Number(d.amount), 0);
                    const ot = r.overtime?.amount ?? 0;
                    const epf = (r.employee.basic_salary + ot) * epfEmployeeRate;
                    const net = r.employee.basic_salary + ot - ded - epf;
                    return (
                      <tr key={r.employee.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <p className="font-medium text-slate-800">{r.employee.full_name}</p>
                          <p className="text-xs text-slate-400">{r.employee.employee_code}</p>
                        </td>
                        <td className="px-4 py-3 text-slate-600">{r.employee.department?.name ?? '—'}</td>
                        <td className="px-4 py-3 text-right text-slate-700">{formatLKR(r.employee.basic_salary)}</td>
                        <td className="px-4 py-3 text-right">
                          {ot > 0 ? (
                            <span className="font-medium text-teal-700" title={`${r.overtime?.hours ?? 0} OT hour(s)`}>+{formatLKR(ot)}</span>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {ded > 0 ? (
                            <span className="font-medium text-red-600">-{formatLKR(ded)}</span>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right text-slate-600">-{formatLKR(epf)}</td>
                        <td className="px-4 py-3 text-right font-semibold text-slate-900">{formatLKR(net)}</td>
                        <td className="px-4 py-3 text-right">
                          <Button size="sm" variant="outline" className="h-8 gap-1.5" onClick={() => setPayslipRow(r)}>
                            <Printer className="h-3.5 w-3.5" />
                            Payslip
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Payslip dialog */}
      <Dialog open={!!payslipRow} onOpenChange={(open) => !open && setPayslipRow(null)}>
        <DialogContent className="max-w-lg">
          {payslipRow && (
            <>
              <DialogHeader>
                <DialogTitle>Payslip — {payslipRow.employee.full_name}</DialogTitle>
                <DialogDescription>
                  {monthNames[periodMonth - 1]} {periodYear} · {payslipRow.employee.employee_code}
                  {payslipRow.employee.department?.name ? ` · ${payslipRow.employee.department.name}` : ''}
                </DialogDescription>
              </DialogHeader>
              <PayslipBody row={payslipRow} epfRate={epfEmployeeRate} onDownload={() => handlePayslipPdf(payslipRow)} />
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function StatCard({ label, value, icon: Icon, color, bg }: {
  label: string; value: string; icon: typeof Wallet; color: string; bg: string;
}) {
  return (
    <Card className="border-slate-200 shadow-sm">
      <CardContent className="pt-5 pb-5">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500">{label}</p>
            <p className="mt-0.5 text-lg font-bold text-slate-900">{value}</p>
          </div>
          <div className={`flex h-10 w-10 items-center justify-center rounded-lg ${bg} ${color}`}>
            <Icon className="h-5 w-5" />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function PayslipBody({ row, epfRate, onDownload }: { row: PayrollRow; epfRate: number; onDownload: () => void }) {
  const ded = row.deductions.reduce((s, d) => s + Number(d.amount), 0);
  const ot = row.overtime?.amount ?? 0;
  const epf = (row.employee.basic_salary + ot) * epfRate;
  const net = row.employee.basic_salary + ot - ded - epf;

  return (
    <div className="space-y-4">
      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Earnings</p>
        <div className="flex justify-between py-1.5 text-sm">
          <span className="text-slate-600">Basic Salary</span>
          <span className="font-medium text-slate-800">LKR {formatLKR(row.employee.basic_salary)}</span>
        </div>
        {ot > 0 && (
          <div className="flex justify-between py-1.5 text-sm">
            <div>
              <span className="text-slate-600">Overtime</span>
              <span className="ml-2 text-xs text-slate-400">{row.overtime?.hours ?? 0} hour(s)</span>
            </div>
            <span className="font-medium text-teal-700">+LKR {formatLKR(ot)}</span>
          </div>
        )}
      </div>

      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Deductions</p>
        {row.deductions.length === 0 ? (
          <div className="flex items-center gap-2 py-1.5 text-sm text-slate-400">
            <CalendarOff className="h-4 w-4" />
            No leave deductions this period
          </div>
        ) : (
          row.deductions.map((d) => (
            <div key={d.id} className="flex items-start justify-between gap-3 py-1.5 text-sm">
              <div className="min-w-0">
                <p className="text-slate-700">{d.description}</p>
                <p className="text-xs text-slate-400">
                  {Number(d.days_deducted)} day(s) × LKR {formatLKR(Number(d.daily_rate))}/day
                </p>
              </div>
              <span className="shrink-0 font-medium text-red-600">-LKR {formatLKR(Number(d.amount))}</span>
            </div>
          ))
        )}
        <div className="flex justify-between py-1.5 text-sm">
          <span className="text-slate-600">EPF ({Math.round(epfRate * 100)}%)</span>
          <span className="font-medium text-red-600">-LKR {formatLKR(epf)}</span>
        </div>
      </div>

      <div className="flex items-center justify-between border-t-2 border-slate-200 pt-3">
        <span className="text-sm font-semibold text-slate-700">Net Pay</span>
        <span className="text-xl font-bold text-green-700">LKR {formatLKR(net)}</span>
      </div>

      <Button onClick={onDownload} className="w-full gap-2">
        <FileDown className="h-4 w-4" />
        Download Payslip PDF
      </Button>
    </div>
  );
}
