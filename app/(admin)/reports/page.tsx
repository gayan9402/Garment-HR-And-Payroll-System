'use client';

import { useEffect, useState, useCallback, useMemo } from 'react';
import { useAuth, isAdmin } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase/client';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { generatePayrollReport, generateEpfEtfReport, generateTaxReport, estimateAPIT, ReportRow } from '@/lib/reports-pdf';
import {
  FileBarChart, FileDown, Loader2, Users, ShieldCheck, Landmark, Wallet,
} from 'lucide-react';

const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function formatLKR(n: number) {
  return n.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

type ReportKind = 'payroll' | 'epf' | 'tax';

const reportTabs: Array<{ key: ReportKind; label: string; description: string }> = [
  { key: 'payroll', label: 'Payroll Summary', description: 'Full monthly breakdown: salary, overtime, deductions, EPF and net pay per employee.' },
  { key: 'epf', label: 'EPF / ETF', description: 'Statutory contribution schedules for remittance: employee 8%, employer 12%, ETF 3%.' },
  { key: 'tax', label: 'APIT Tax', description: 'Estimated tax per employee using the progressive tax table (monthly threshold LKR 100,000).' },
];

export default function ReportsPage() {
  const { profile } = useAuth();
  const { toast } = useToast();
  const admin = isAdmin(profile?.role);

  const now = new Date();
  const [periodYear, setPeriodYear] = useState(now.getFullYear());
  const [periodMonth, setPeriodMonth] = useState(now.getMonth() + 1);
  const [tab, setTab] = useState<ReportKind>('payroll');

  const [rows, setRows] = useState<ReportRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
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
          .select('employee_id, amount')
          .eq('organization_id', profile.organization_id)
          .eq('period_year', periodYear)
          .eq('period_month', periodMonth),
        supabase
          .from('overtime_hours')
          .select('employee_id, amount')
          .eq('organization_id', profile.organization_id)
          .gte('work_date', monthStart)
          .lt('work_date', monthEnd),
        supabase
          .from('system_settings')
          .select('key, value')
          .eq('organization_id', profile.organization_id)
          .in('key', ['epf_employee_rate', 'epf_employer_rate', 'etf_employer_rate']),
      ]);
      if (empRes.error) throw empRes.error;

      const rates = {
        epfEe: Number((setRes.data ?? []).find((s: { key: string }) => s.key === 'epf_employee_rate')?.value ?? 0.08),
        epfEr: Number((setRes.data ?? []).find((s: { key: string }) => s.key === 'epf_employer_rate')?.value ?? 0.12),
        etfEr: Number((setRes.data ?? []).find((s: { key: string }) => s.key === 'etf_employer_rate')?.value ?? 0.03),
      };

      const dedByEmp: Record<string, number> = {};
      (dedRes.data ?? []).forEach((d: { employee_id: string; amount: number }) => {
        dedByEmp[d.employee_id] = (dedByEmp[d.employee_id] ?? 0) + Number(d.amount);
      });
      const otByEmp: Record<string, number> = {};
      (otRes.data ?? []).forEach((o: { employee_id: string; amount: number }) => {
        otByEmp[o.employee_id] = (otByEmp[o.employee_id] ?? 0) + Number(o.amount);
      });

      const reportRows: ReportRow[] = ((empRes.data ?? []) as unknown as Array<{
        id: string; full_name: string; employee_code: string; basic_salary: number;
        department: { name: string } | null;
      }>).map((e) => {
        const basic = Number(e.basic_salary);
        const ot = otByEmp[e.id] ?? 0;
        const ded = dedByEmp[e.id] ?? 0;
        const taxable = basic + ot;
        const epfEe = taxable * rates.epfEe;
        const apit = estimateAPIT(taxable);
        return {
          employee_code: e.employee_code,
          full_name: e.full_name,
          department: e.department?.name ?? '—',
          basic_salary: basic,
          overtime: ot,
          deductions: ded,
          epf_employee: epfEe,
          etf_employer: taxable * rates.etfEr,
          taxable,
          apit,
          net_pay: taxable - ded - epfEe - apit,
        };
      });

      setRows(reportRows);
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unknown error loading reports');
    } finally {
      setLoading(false);
    }
  }, [profile?.organization_id, periodYear, periodMonth]);

  useEffect(() => {
    if (admin) loadData();
    else setLoading(false);
  }, [admin, loadData]);

  const totals = useMemo(() => rows.reduce(
    (acc, r) => ({
      net: acc.net + r.net_pay,
      apit: acc.apit + r.apit,
      epf: acc.epf + r.epf_employee,
      etf: acc.etf + r.etf_employer,
    }),
    { net: 0, apit: 0, epf: 0, etf: 0 }
  ), [rows]);

  function handleExport() {
    if (rows.length === 0) return;
    setExporting(true);
    try {
      const data = { rows, month: periodMonth, year: periodYear, orgName: 'StitchLine HRMS' };
      if (tab === 'payroll') generatePayrollReport(data);
      else if (tab === 'epf') generateEpfEtfReport(data);
      else generateTaxReport(data);
      toast({
        title: 'Report downloaded',
        description: `${reportTabs.find((t) => t.key === tab)?.label} — ${monthNames[periodMonth - 1]} ${periodYear}.`,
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

  if (!admin) {
    return (
      <div className="space-y-4">
        <h2 className="text-xl font-bold text-slate-900">Reports</h2>
        <Card className="border-slate-200 shadow-sm">
          <CardContent className="py-10 text-center text-sm text-slate-500">
            Reports are only visible to HR administrators.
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

  const activeTab = reportTabs.find((t) => t.key === tab)!;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Reports & Analytics</h2>
          <p className="text-sm text-slate-500">{activeTab.description}</p>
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
            <Button onClick={handleExport} disabled={exporting || rows.length === 0} className="gap-2">
              {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
              Download PDF
            </Button>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          Failed to load reports: {error}
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-2 overflow-x-auto">
        {reportTabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`shrink-0 rounded-lg border px-4 py-2 text-sm font-medium transition-colors ${
              tab === t.key
                ? 'border-primary bg-primary text-white'
                : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            <FileBarChart className="mr-2 inline h-4 w-4" />
            {t.label}
          </button>
        ))}
      </div>

      {/* Summary cards per tab */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border-slate-200 shadow-sm">
          <CardContent className="pt-5 pb-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-slate-500">Employees</p>
                <p className="text-lg font-bold text-slate-900">{rows.length}</p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                <Users className="h-5 w-5" />
              </div>
            </div>
          </CardContent>
        </Card>
        <Card className="border-slate-200 shadow-sm">
          <CardContent className="pt-5 pb-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-slate-500">Total Net Pay</p>
                <p className="text-lg font-bold text-green-700">LKR {formatLKR(totals.net)}</p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-green-50 text-green-600">
                <Wallet className="h-5 w-5" />
              </div>
            </div>
          </CardContent>
        </Card>
        <Card className="border-slate-200 shadow-sm">
          <CardContent className="pt-5 pb-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-slate-500">EPF (employee 8%)</p>
                <p className="text-lg font-bold text-amber-700">LKR {formatLKR(totals.epf)}</p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
                <ShieldCheck className="h-5 w-5" />
              </div>
            </div>
          </CardContent>
        </Card>
        <Card className="border-slate-200 shadow-sm">
          <CardContent className="pt-5 pb-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-slate-500">ETF (employer 3%)</p>
                <p className="text-lg font-bold text-purple-700">LKR {formatLKR(totals.etf)}</p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-purple-50 text-purple-600">
                <Landmark className="h-5 w-5" />
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Preview table (matches PDF content) */}
      <Card className="border-slate-200 shadow-sm">
        <CardContent className="p-0">
          {rows.length === 0 ? (
            <div className="py-14 text-center">
              <FileBarChart className="mx-auto h-10 w-10 text-slate-300" />
              <p className="mt-3 text-sm text-slate-500">No active employees for this period</p>
            </div>
          ) : tab === 'payroll' ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                    <th className="px-4 py-3 font-medium">Employee</th>
                    <th className="px-4 py-3 text-right font-medium">Basic</th>
                    <th className="px-4 py-3 text-right font-medium">OT</th>
                    <th className="px-4 py-3 text-right font-medium">Deduct</th>
                    <th className="px-4 py-3 text-right font-medium">EPF-EE</th>
                    <th className="px-4 py-3 text-right font-medium">Net Pay</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((r) => (
                    <tr key={r.employee_code} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">
                        <span className="font-medium text-slate-800">{r.full_name}</span>
                        <span className="ml-2 text-xs text-slate-400">{r.employee_code}</span>
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-700">{formatLKR(r.basic_salary)}</td>
                      <td className="px-4 py-2.5 text-right text-teal-700">{r.overtime > 0 ? `+${formatLKR(r.overtime)}` : '—'}</td>
                      <td className="px-4 py-2.5 text-right text-red-600">{r.deductions > 0 ? `-${formatLKR(r.deductions)}` : '—'}</td>
                      <td className="px-4 py-2.5 text-right text-slate-600">{formatLKR(r.epf_employee)}</td>
                      <td className="px-4 py-2.5 text-right font-semibold text-slate-900">{formatLKR(r.net_pay)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : tab === 'epf' ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                    <th className="px-4 py-3 font-medium">Employee</th>
                    <th className="px-4 py-3 text-right font-medium">EPF Basis</th>
                    <th className="px-4 py-3 text-right font-medium">EPF 8%</th>
                    <th className="px-4 py-3 text-right font-medium">EPF 12%</th>
                    <th className="px-4 py-3 text-right font-medium">ETF 3%</th>
                    <th className="px-4 py-3 text-right font-medium">Total Remit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((r) => {
                    const basis = r.basic_salary + r.overtime;
                    const epfEe = r.epf_employee;
                    const epfEr = basis * 0.12;
                    const etfEr = r.etf_employer;
                    return (
                      <tr key={r.employee_code} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5">
                          <span className="font-medium text-slate-800">{r.full_name}</span>
                          <span className="ml-2 text-xs text-slate-400">{r.employee_code}</span>
                        </td>
                        <td className="px-4 py-2.5 text-right text-slate-700">{formatLKR(basis)}</td>
                        <td className="px-4 py-2.5 text-right text-amber-700">{formatLKR(epfEe)}</td>
                        <td className="px-4 py-2.5 text-right text-amber-700">{formatLKR(epfEr)}</td>
                        <td className="px-4 py-2.5 text-right text-purple-700">{formatLKR(etfEr)}</td>
                        <td className="px-4 py-2.5 text-right font-semibold text-slate-900">{formatLKR(epfEe + epfEr + etfEr)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                    <th className="px-4 py-3 font-medium">Employee</th>
                    <th className="px-4 py-3 text-right font-medium">Taxable (Monthly)</th>
                    <th className="px-4 py-3 text-right font-medium">APIT</th>
                    <th className="px-4 py-3 text-right font-medium">Basis</th>
                    <th className="px-4 py-3 text-right font-medium">Net Pay</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((r) => (
                    <tr key={r.employee_code} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">
                        <span className="font-medium text-slate-800">{r.full_name}</span>
                        <span className="ml-2 text-xs text-slate-400">{r.employee_code}</span>
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-700">{formatLKR(r.taxable)}</td>
                      <td className="px-4 py-2.5 text-right text-red-600">{formatLKR(r.apit)}</td>
                      <td className="px-4 py-2.5 text-right text-xs text-slate-400">{r.taxable <= 100000 ? 'Below threshold' : 'Progressive'}</td>
                      <td className="px-4 py-2.5 text-right font-semibold text-slate-900">{formatLKR(r.net_pay)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
