'use client';

import { usePathname } from 'next/navigation';
import { AuthGuard } from '@/components/auth-guard';
import { Sidebar } from '@/components/admin/sidebar';

const pageMeta: Record<string, { title: string; subtitle?: string }> = {
  '/dashboard': { title: 'Dashboard', subtitle: 'Real-time attendance and payroll overview' },
  '/employees': { title: 'Employees', subtitle: 'Manage your workforce' },
  '/shifts': { title: 'Shift Management', subtitle: 'Define work schedules and grace periods' },
  '/attendance': { title: 'Attendance', subtitle: 'Track and review attendance records' },
  '/attendance/qr': { title: 'GPS & QR Attendance', subtitle: 'Factory QR attendance display' },
  '/overtime': { title: 'Overtime', subtitle: 'Manage overtime requests and approvals' },
  '/leave': { title: 'Leave Management', subtitle: 'Leave requests and balances' },
  '/payroll': { title: 'Payroll', subtitle: 'Payroll processing and payslips' },
  '/reports': { title: 'Reports', subtitle: 'Analytics and exportable reports' },
  '/settings': { title: 'Settings', subtitle: 'System configuration' },
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const meta = pageMeta[pathname] ?? { title: 'StitchLine HRMS' };

  return (
    <AuthGuard>
      <div className="min-h-screen bg-slate-50">
        <Sidebar />
        <div className="ml-64">
          <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-slate-200 bg-white/90 px-6 backdrop-blur">
            <div>
              <h1 className="text-lg font-bold text-slate-900">{meta.title}</h1>
              {meta.subtitle && <p className="text-xs text-slate-500">{meta.subtitle}</p>}
            </div>
          </header>
          <main className="p-6">{children}</main>
        </div>
      </div>
    </AuthGuard>
  );
}
