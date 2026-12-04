'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { UserRole } from '@/lib/types';
import {
  LayoutDashboard,
  Users,
  CalendarCheck,
  Clock,
  CalendarDays,
  Wallet,
  Settings,
  FileBarChart,
  ShieldCheck,
  Factory,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';

interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  roles?: UserRole[];
  badge?: string;
}

const navItems: NavItem[] = [
  { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
  { label: 'Employees', href: '/employees', icon: Users, roles: ['super_admin', 'hr_admin', 'manager'] },
  { label: 'Shifts', href: '/shifts', icon: Clock, roles: ['super_admin', 'hr_admin'] },
  { label: 'Attendance', href: '/attendance', icon: CalendarCheck, roles: ['super_admin', 'hr_admin', 'manager'] },
  { label: 'GPS Check-in', href: '/attendance/qr', icon: ShieldCheck, roles: ['super_admin', 'hr_admin'], badge: 'Soon' },
  { label: 'Overtime', href: '/overtime', icon: Clock, roles: ['super_admin', 'hr_admin', 'manager'] },
  { label: 'Leave', href: '/leave', icon: CalendarDays, roles: ['super_admin', 'hr_admin', 'manager'] },
  { label: 'Payroll', href: '/payroll', icon: Wallet, roles: ['super_admin', 'hr_admin'] },
  { label: 'Reports', href: '/reports', icon: FileBarChart, roles: ['super_admin', 'hr_admin'] },
  { label: 'Settings', href: '/settings', icon: Settings, roles: ['super_admin', 'hr_admin'] },
];

const roleLabels: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  hr_admin: 'HR Admin',
  manager: 'Manager',
  employee: 'Employee',
};

export function Sidebar() {
  const pathname = usePathname();
  const { profile } = useAuth();

  const visibleItems = navItems.filter(
    (item) => !item.roles || (profile && item.roles.includes(profile.role))
  );

  return (
    <aside className="fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-[hsl(var(--sidebar))] text-[hsl(var(--sidebar-foreground))]">
      <div className="flex h-16 items-center gap-3 border-b border-white/10 px-5">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary shadow-md shadow-primary/30">
          <Factory className="h-5 w-5 text-white" />
        </div>
        <div className="flex flex-col leading-tight">
          <span className="text-sm font-bold text-white">StitchLine</span>
          <span className="text-[11px] text-slate-400">HRMS</span>
        </div>
      </div>

      <nav className="scrollbar-thin flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {visibleItems.map((item) => {
          const active = pathname === item.href || pathname.startsWith(item.href + '/');
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-all',
                active
                  ? 'bg-primary text-white shadow-sm shadow-primary/30'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
              )}
            >
              <Icon className={cn('h-4.5 w-4.5 shrink-0', active ? 'text-white' : 'text-slate-400 group-hover:text-white')} />
              <span className="flex-1">{item.label}</span>
              {item.badge && (
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-medium text-slate-300">
                  {item.badge}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-white/10 px-4 py-3">
        <div className="rounded-lg bg-white/5 px-3 py-2.5">
          <p className="text-xs font-medium text-slate-300">Signed in as</p>
          <p className="truncate text-sm font-semibold text-white">{profile?.full_name}</p>
          <p className="text-xs text-slate-400">{profile ? roleLabels[profile.role] : ''}</p>
        </div>
      </div>
    </aside>
  );
}
