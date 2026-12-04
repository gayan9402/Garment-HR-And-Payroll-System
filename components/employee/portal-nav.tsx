'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Home, QrCode, Clock, CalendarDays, User } from 'lucide-react';
import { cn } from '@/lib/utils';

const navItems = [
  { label: 'Home', href: '/portal', icon: Home },
  { label: 'Check-in', href: '/portal/check-in', icon: Clock },
  { label: 'QR', href: '/portal/qr', icon: QrCode },
  { label: 'Leave', href: '/portal/leave', icon: CalendarDays },
  { label: 'Profile', href: '/portal/profile', icon: User },
];

export function EmployeePortalNav() {
  const pathname = usePathname();

  return (
    <nav className="fixed bottom-0 left-1/2 z-40 flex h-16 w-full max-w-md -translate-x-1/2 items-center justify-around border-t border-slate-200 bg-white/95 backdrop-blur">
      {navItems.map((item) => {
        const active = pathname === item.href;
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              'flex flex-1 flex-col items-center gap-1 py-2 text-[11px] font-medium transition-colors',
              active ? 'text-primary' : 'text-slate-400 hover:text-slate-600'
            )}
          >
            <Icon className="h-5 w-5" />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
