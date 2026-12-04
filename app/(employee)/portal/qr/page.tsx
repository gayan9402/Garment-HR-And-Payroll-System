'use client';

import { useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase/client';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import { QrCode, Loader2, ShieldCheck, ShieldAlert, Keyboard } from 'lucide-react';

interface QrVerifyResult {
  success: boolean;
  error?: string;
  action?: string;
  status?: string;
  late_minutes?: number;
  working_hours?: number;
  overtime_hours?: number;
  check_in_at?: string;
  check_out_at?: string;
}

export default function QrAttendancePage() {
  const { profile, session } = useAuth();
  const { toast } = useToast();
  const [token, setToken] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [lastResult, setLastResult] = useState<QrVerifyResult | null>(null);

  async function handleVerify(action: 'auto' | 'check_in' | 'check_out') {
    if (!token.trim() || !session?.access_token) {
      toast({ title: 'Enter the code', description: 'Type or paste the code shown on the factory QR display screen.', variant: 'destructive' });
      return;
    }
    setSubmitting(true);
    setLastResult(null);

    try {
      const { data, error } = await supabase.rpc('verify_attendance_qr', {
        p_token: token.trim(),
        p_action: action,
      });

      if (error) throw error;
      const result = data as QrVerifyResult;
      setLastResult(result);

      if (result.success) {
        toast({ title: `Successfully ${result.action === 'check_in' ? 'checked in' : 'checked out'}!` });
        setToken('');
      } else {
        toast({ title: 'QR verification failed', description: result.error, variant: 'destructive' });
      }
    } catch (err: any) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4 p-5 pt-8">
      <div className="text-center">
        <h1 className="text-xl font-bold text-slate-900">QR Attendance</h1>
        <p className="text-sm text-slate-500">Backup method when GPS is unavailable</p>
      </div>

      <Card className="border-slate-200 shadow-sm">
        <CardContent className="pt-5">
          <div className="flex flex-col items-center gap-3 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <QrCode className="h-8 w-8" />
            </div>
            <p className="text-sm text-slate-600">
              Ask the supervisor to show the factory QR code, then enter the short code displayed beneath it.
            </p>
          </div>

          <div className="mt-4 space-y-3">
            <div className="relative">
              <Keyboard className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Paste the QR code value"
                className="pl-9 font-mono"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Button onClick={() => handleVerify('check_in')} disabled={submitting || !token.trim()} className="bg-green-600 hover:bg-green-700">
                {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Check-in
              </Button>
              <Button onClick={() => handleVerify('check_out')} disabled={submitting || !token.trim()} variant="outline">
                {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Check-out
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {lastResult && (
        <Card className={lastResult.success ? 'border-green-200 bg-green-50/50' : 'border-red-200 bg-red-50/50'}>
          <CardContent className="pt-5 text-center">
            {lastResult.success ? (
              <>
                <ShieldCheck className="mx-auto h-8 w-8 text-green-600" />
                <p className="mt-2 text-sm font-semibold text-green-800">
                  {lastResult.action === 'check_in' ? 'Checked in' : 'Checked out'} — server verified
                </p>
                {lastResult.status === 'late' && <p className="text-xs text-green-700">{lastResult.late_minutes} min late</p>}
                {lastResult.working_hours && lastResult.working_hours > 0 && (
                  <p className="text-xs text-green-700">{lastResult.working_hours}h worked</p>
                )}
              </>
            ) : (
              <>
                <ShieldAlert className="mx-auto h-8 w-8 text-red-600" />
                <p className="mt-2 text-sm font-semibold text-red-800">{lastResult.error}</p>
              </>
            )}
          </CardContent>
        </Card>
      )}

      <p className="px-2 text-center text-[11px] text-slate-400">
        QR codes are single-use and expire quickly. The server generates the official timestamp and logs every scan.
      </p>
    </div>
  );
}
