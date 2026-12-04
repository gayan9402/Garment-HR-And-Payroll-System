'use client';

import { useEffect, useState, useCallback } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { useAuth, isAdmin } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase/client';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import { QrCode, RefreshCw, Clock, ShieldCheck } from 'lucide-react';

interface QrGenResult {
  success: boolean;
  error?: string;
  token?: string;
  expires_at?: string;
  expiry_seconds?: number;
}

export default function QrDisplayPage() {
  const { profile, session } = useAuth();
  const { toast } = useToast();
  const canManage = isAdmin(profile?.role);

  const [token, setToken] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);

  const generate = useCallback(async () => {
    if (!session?.access_token) return;
    setGenerating(true);
    try {
      const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/attendance-qr-gen`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ purpose: 'attendance' }),
      });
      const result: QrGenResult = await response.json();
      if (result.success && result.token) {
        setToken(result.token);
        setExpiresAt(result.expires_at ?? null);
        setSecondsLeft(result.expiry_seconds ?? 60);
      } else {
        toast({ title: 'Could not generate QR code', description: result.error, variant: 'destructive' });
      }
    } catch (err: any) {
      toast({ title: 'Network error', description: err.message, variant: 'destructive' });
    } finally {
      setGenerating(false);
      setLoading(false);
    }
  }, [session?.access_token, toast]);

  useEffect(() => {
    if (canManage) generate();
    else setLoading(false);
  }, [canManage, generate]);

  // Countdown timer + auto-refresh
  useEffect(() => {
    if (!expiresAt) return;
    const interval = setInterval(() => {
      const remaining = Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000));
      setSecondsLeft(remaining);
      if (remaining === 0) {
        generate();
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [expiresAt, generate]);

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="mx-auto h-[480px] w-full max-w-md rounded-xl" />
      </div>
    );
  }

  if (!canManage) {
    return (
      <Card className="mx-auto max-w-md border-amber-200">
        <CardContent className="pt-6 text-center">
          <p className="text-sm text-amber-700">Only Super Admin and HR Admin can display the factory QR code.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Factory QR Attendance Display</h2>
        <p className="text-sm text-slate-500">Show this screen at the factory entrance. The code refreshes automatically for security.</p>
      </div>

      <Card className="mx-auto max-w-md border-slate-200 shadow-lg">
        <CardContent className="flex flex-col items-center gap-5 pt-8 pb-8">
          {token ? (
            <>
              <div className="rounded-2xl border-4 border-primary/20 bg-white p-5 shadow-inner">
                <QRCodeSVG
                  value={token}
                  size={256}
                  level="M"
                  className="text-slate-900"
                />
              </div>

              <div className="w-full rounded-lg bg-slate-50 p-4 text-center">
                <p className="text-xs text-slate-500">Manual entry code (for employees without a camera):</p>
                <p className="mt-1 break-all font-mono text-sm font-semibold text-slate-800">{token}</p>
              </div>

              <div className="flex w-full items-center justify-between rounded-lg border border-slate-200 px-4 py-3">
                <div className="flex items-center gap-2 text-sm text-slate-600">
                  <Clock className="h-4 w-4 text-primary" />
                  <span>Expires in</span>
                </div>
                <span className={`text-lg font-bold tabular-nums ${secondsLeft <= 10 ? 'text-red-600' : 'text-slate-800'}`}>
                  {secondsLeft}s
                </span>
              </div>

              <div className="flex w-full gap-3">
                <Button variant="outline" className="flex-1" onClick={generate} disabled={generating}>
                  <RefreshCw className={`mr-2 h-4 w-4 ${generating ? 'animate-spin' : ''}`} />
                  New code now
                </Button>
              </div>

              <div className="flex items-center gap-2 text-xs text-slate-400">
                <ShieldCheck className="h-4 w-4 text-green-500" />
                Single-use tokens — each employee scan consumes the code
              </div>
            </>
          ) : (
            <div className="flex flex-col items-center gap-3 py-12 text-center">
              <QrCode className="h-10 w-10 text-slate-300" />
              <p className="text-sm text-slate-500">No active QR code</p>
              <Button onClick={generate} disabled={generating}>
                {generating && <RefreshCw className="mr-2 h-4 w-4 animate-spin" />}
                Generate code
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <p className="mx-auto max-w-md text-center text-[11px] text-slate-400">
        Employees scan or type this code on their employee portal QR page. Every scan is validated server-side,
        logged, and cannot be replayed. The code regenerates automatically when it expires.
      </p>
    </div>
  );
}
