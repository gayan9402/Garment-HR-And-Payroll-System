'use client';

import { useEffect, useState } from 'react';
import { useAuth, isAdmin } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase/client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Settings as SettingsIcon, MapPin, Clock, Shield, Percent } from 'lucide-react';

interface SettingRow {
  id: string;
  key: string;
  value: unknown;
  description: string | null;
}

const settingLabels: Record<string, { label: string; icon: any; group: string }> = {
  attendance_radius_meters: { label: 'Attendance Radius', icon: MapPin, group: 'Attendance' },
  qr_token_expiry_seconds: { label: 'QR Token Expiry', icon: Clock, group: 'Attendance' },
  late_grace_minutes: { label: 'Late Grace Period', icon: Clock, group: 'Attendance' },
  epf_employee_rate: { label: 'EPF Employee Rate', icon: Percent, group: 'Payroll' },
  epf_employer_rate: { label: 'EPF Employer Rate', icon: Percent, group: 'Payroll' },
  etf_employer_rate: { label: 'ETF Employer Rate', icon: Percent, group: 'Payroll' },
  overtime_rate_multiplier: { label: 'Overtime Multiplier', icon: Percent, group: 'Payroll' },
};

function formatValue(key: string, value: unknown): string {
  if (key.includes('rate') || key.includes('multiplier')) {
    const num = Number(value);
    return `${(num * 100).toFixed(0)}%`;
  }
  if (key.includes('seconds')) {
    return `${value}s`;
  }
  if (key.includes('meters')) {
    return `${value} m`;
  }
  if (key.includes('minutes')) {
    return `${value} min`;
  }
  return String(value);
}

export default function SettingsPage() {
  const { profile } = useAuth();
  const canEdit = isAdmin(profile?.role);
  const [settings, setSettings] = useState<SettingRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!profile?.organization_id) return;
    (async () => {
      const { data, error: err } = await supabase
        .from('system_settings')
        .select('*')
        .eq('organization_id', profile.organization_id)
        .order('key');
      if (err) {
        setError(err.message);
      } else {
        setSettings(data as SettingRow[]);
      }
      setLoading(false);
    })();
  }, [profile?.organization_id]);

  const grouped: Record<string, SettingRow[]> = {};
  settings.forEach((s) => {
    const meta = settingLabels[s.key];
    const group = meta?.group ?? 'General';
    if (!grouped[group]) grouped[group] = [];
    grouped[group].push(s);
  });

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  if (error) {
    return <Card><CardContent className="pt-6 text-sm text-destructive">Failed to load settings: {error}</CardContent></Card>;
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-slate-900">System Settings</h2>
        <p className="text-sm text-slate-500">Configurable rules and rates for attendance, payroll, and statutory contributions</p>
      </div>

      {!canEdit && (
        <div className="rounded-lg border border-blue-200 bg-blue-50/50 px-4 py-3 text-sm text-blue-700">
          You have view-only access. Only Super Admin and HR Admin can modify settings.
        </div>
      )}

      {Object.entries(grouped).map(([group, rows]) => (
        <Card key={group} className="border-slate-200 shadow-sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <SettingsIcon className="h-4 w-4 text-primary" />
              {group}
            </CardTitle>
            <CardDescription>Configuration for {group.toLowerCase()} rules</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid gap-3 md:grid-cols-2">
              {rows.map((s) => {
                const meta = settingLabels[s.key];
                const Icon = meta?.icon ?? SettingsIcon;
                return (
                  <div key={s.id} className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50/50 px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white text-slate-500 shadow-sm">
                        <Icon className="h-4 w-4" />
                      </div>
                      <div>
                        <p className="text-sm font-medium text-slate-700">{meta?.label ?? s.key}</p>
                        <p className="text-xs text-slate-500">{s.description ?? ''}</p>
                      </div>
                    </div>
                    <Badge variant="secondary" className="font-mono text-sm">
                      {formatValue(s.key, s.value)}
                    </Badge>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      ))}

      <Card className="border-slate-200 shadow-sm">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Shield className="h-4 w-4 text-primary" />
            Security & Access
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50/50 px-4 py-3">
              <div>
                <p className="text-sm font-medium text-slate-700">Row Level Security</p>
                <p className="text-xs text-slate-500">Database-level access control</p>
              </div>
              <Badge className="bg-green-100 text-green-700 border-green-200">Enabled</Badge>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50/50 px-4 py-3">
              <div>
                <p className="text-sm font-medium text-slate-700">Audit Logging</p>
                <p className="text-xs text-slate-500">All changes are tracked</p>
              </div>
              <Badge className="bg-green-100 text-green-700 border-green-200">Active</Badge>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
