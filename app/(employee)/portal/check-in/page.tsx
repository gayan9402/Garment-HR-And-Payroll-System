'use client';

import { useEffect, useState, useCallback } from 'react';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase/client';
import { AttendanceRecord, FactoryLocation } from '@/lib/types';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import { useRouter } from 'next/navigation';
import { Loader2, LogIn, LogOut, MapPin, ShieldCheck, ShieldAlert, WifiOff, RefreshCw } from 'lucide-react';

interface GeolocationState {
  status: 'idle' | 'requesting' | 'granted' | 'denied' | 'unavailable' | 'timeout';
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  error: string | null;
}

interface VerifyResult {
  success: boolean;
  error?: string;
  action?: string;
  status?: string;
  late_minutes?: number;
  working_hours?: number;
  overtime_hours?: number;
  early_departure_minutes?: number;
  distance_meters?: number;
  allowed_radius?: number;
  check_in_at?: string;
  check_out_at?: string;
}

function formatTime(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

export default function CheckInPage() {
  const { profile, session } = useAuth();
  const { toast } = useToast();
  const router = useRouter();

  const [geo, setGeo] = useState<GeolocationState>({ status: 'idle', latitude: null, longitude: null, accuracy: null, error: null });
  const [todayRecord, setTodayRecord] = useState<AttendanceRecord | null>(null);
  const [factory, setFactory] = useState<FactoryLocation | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [lastResult, setLastResult] = useState<VerifyResult | null>(null);
  const [loading, setLoading] = useState(true);

  const loadTodayRecord = useCallback(async () => {
    if (!profile?.employee_id) return null;
    const today = new Date().toISOString().split('T')[0];
    const { data } = await supabase
      .from('attendance_records')
      .select('*')
      .eq('employee_id', profile.employee_id)
      .eq('attendance_date', today)
      .maybeSingle();
    setTodayRecord((data as AttendanceRecord) ?? null);
    return data as AttendanceRecord | null;
  }, [profile?.employee_id]);

  useEffect(() => {
    if (!profile?.organization_id) return;
    let active = true;
    (async () => {
      const { data: loc } = await supabase
        .from('factory_locations')
        .select('*')
        .eq('organization_id', profile.organization_id!)
        .eq('is_active', true)
        .order('created_at', { ascending: false })
        .limit(1);
      if (!active) return;
      setFactory((loc as FactoryLocation[])?.[0] ?? null);
      await loadTodayRecord();
      if (active) setLoading(false);
    })();
    return () => { active = false; };
  }, [profile?.organization_id, loadTodayRecord]);

  const requestLocation = useCallback(() => {
    if (!('geolocation' in navigator)) {
      setGeo({ status: 'unavailable', latitude: null, longitude: null, accuracy: null, error: 'Location services are not available on this device' });
      return;
    }
    setGeo({ status: 'requesting', latitude: null, longitude: null, accuracy: null, error: null });
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setGeo({
          status: 'granted',
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
          error: null,
        });
      },
      (err) => {
        const status = err.code === err.PERMISSION_DENIED ? 'denied' : err.code === err.TIMEOUT ? 'timeout' : 'unavailable';
        const messages: Record<string, string> = {
          denied: 'Location permission was denied. Please allow location access in your browser settings to check in.',
          timeout: 'Getting your location took too long. Please try again.',
          unavailable: 'Your location could not be determined. You can use QR attendance as a backup.',
        };
        setGeo({ status, latitude: null, longitude: null, accuracy: null, error: messages[status] });
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 }
    );
  }, []);

  useEffect(() => {
    requestLocation();
  }, [requestLocation]);

  async function handleAttendance() {
    if (!session?.access_token || !geo.latitude || !geo.longitude) return;
    setSubmitting(true);
    setLastResult(null);

    const url = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/attendance-gps`;
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          latitude: geo.latitude,
          longitude: geo.longitude,
          accuracy: geo.accuracy,
          action: 'auto',
        }),
      });

      const result: VerifyResult = await response.json();
      setLastResult(result);

      if (result.success) {
        const label = result.action === 'check_in' ? 'checked in' : 'checked out';
        toast({ title: `Successfully ${label}!`, description: result.status === 'late' ? `You were ${result.late_minutes} minutes late.` : undefined });
        await loadTodayRecord();
      } else {
        toast({ title: 'Attendance failed', description: result.error, variant: 'destructive' });
      }
    } catch {
      toast({ title: 'Network error', description: 'Could not reach the server. Check your connection and try again.', variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  }

  const checkedIn = !!todayRecord?.check_in_at;
  const checkedOut = !!todayRecord?.check_out_at;
  const canSubmit = geo.status === 'granted' && !submitting && !checkedOut;
  const insideRadius = lastResult?.success && lastResult.distance_meters != null;

  return (
    <div className="space-y-4 p-5 pt-8">
      <div className="text-center">
        <h1 className="text-xl font-bold text-slate-900">GPS Attendance</h1>
        <p className="text-sm text-slate-500">Verify your location at the factory to record attendance</p>
      </div>

      {/* Location status card */}
      <Card className={geo.status === 'granted' ? 'border-green-200 bg-green-50/50' : 'border-slate-200'}>
        <CardContent className="pt-5">
          {geo.status === 'requesting' && (
            <div className="flex flex-col items-center gap-3 py-6 text-center">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
              <p className="text-sm text-slate-600">Getting your current location…</p>
            </div>
          )}

          {geo.status === 'idle' && (
            <div className="flex flex-col items-center gap-3 py-6 text-center">
              <MapPin className="h-8 w-8 text-slate-400" />
              <Button variant="outline" size="sm" onClick={requestLocation}>Retry location</Button>
            </div>
          )}

          {geo.status === 'denied' && (
            <div className="flex flex-col items-center gap-3 py-4 text-center">
              <ShieldAlert className="h-8 w-8 text-red-500" />
              <p className="text-sm text-red-700">{geo.error}</p>
              <p className="text-xs text-slate-500">
                You can use <button className="font-semibold underline" onClick={() => router.push('/portal/qr')}>QR attendance</button> as a backup.
              </p>
            </div>
          )}

          {(geo.status === 'unavailable' || geo.status === 'timeout') && (
            <div className="flex flex-col items-center gap-3 py-4 text-center">
              <WifiOff className="h-8 w-8 text-amber-500" />
              <p className="text-sm text-amber-700">{geo.error}</p>
              <Button variant="outline" size="sm" onClick={requestLocation}>
                <RefreshCw className="mr-2 h-4 w-4" />
                Try again
              </Button>
            </div>
          )}

          {geo.status === 'granted' && (
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-green-100 text-green-600">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div className="flex-1">
                  <p className="text-sm font-semibold text-slate-800">Location captured</p>
                  <p className="text-xs text-slate-500">GPS accuracy: ±{Math.round(geo.accuracy ?? 0)}m</p>
                </div>
                <Button variant="ghost" size="icon" className="h-8 w-8" onClick={requestLocation}>
                  <RefreshCw className="h-4 w-4" />
                </Button>
              </div>
              {factory && (
                <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-600">
                  <p className="flex items-center gap-1.5 font-medium text-slate-700">
                    <MapPin className="h-3.5 w-3.5 text-primary" />
                    {factory.name}
                  </p>
                  <p className="mt-0.5 pl-5">Allowed radius: {factory.allowed_radius_meters}m — verified on the server when you submit</p>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Today's record summary */}
      {todayRecord && (
        <Card className="border-slate-200 shadow-sm">
          <CardContent className="pt-5">
            <h2 className="mb-3 text-sm font-semibold text-slate-700">Today's Record</h2>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3">
                <p className="text-xs text-slate-500">Check-in</p>
                <p className="text-base font-bold text-slate-800">{formatTime(todayRecord.check_in_at)}</p>
                {todayRecord.check_in_distance_meters != null && (
                  <p className="text-[11px] text-slate-400">{Math.round(todayRecord.check_in_distance_meters)}m from factory</p>
                )}
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3">
                <p className="text-xs text-slate-500">Check-out</p>
                <p className="text-base font-bold text-slate-800">{formatTime(todayRecord.check_out_at)}</p>
                {todayRecord.working_hours > 0 && (
                  <p className="text-[11px] text-slate-400">{todayRecord.working_hours}h worked</p>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Last verification result */}
      {lastResult && (
        <Card className={lastResult.success ? 'border-green-200 bg-green-50/50' : 'border-red-200 bg-red-50/50'}>
          <CardContent className="pt-5 text-center">
            {lastResult.success ? (
              <>
                <ShieldCheck className="mx-auto h-8 w-8 text-green-600" />
                <p className="mt-2 text-sm font-semibold text-green-800">
                  {lastResult.action === 'check_in' ? 'Checked in' : 'Checked out'} at {formatTime(lastResult.action === 'check_in' ? lastResult.check_in_at ?? null : lastResult.check_out_at ?? null)}
                </p>
                <p className="text-xs text-green-700">
                  {lastResult.distance_meters}m from factory — verified by server
                  {lastResult.status === 'late' ? ` — ${lastResult.late_minutes} min late` : ''}
                  {lastResult.overtime_hours && lastResult.overtime_hours > 0 ? ` — ${lastResult.overtime_hours}h overtime` : ''}
                </p>
              </>
            ) : (
              <>
                <ShieldAlert className="mx-auto h-8 w-8 text-red-600" />
                <p className="mt-2 text-sm font-semibold text-red-800">{lastResult.error}</p>
                {lastResult.distance_meters != null && lastResult.allowed_radius != null && (
                  <p className="text-xs text-red-600">You are {lastResult.distance_meters}m away; the allowed radius is {lastResult.allowed_radius}m.</p>
                )}
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* Main action buttons */}
      <div className="space-y-3 pt-2">
        {checkedOut ? (
          <Button disabled className="h-24 w-full text-lg font-bold" variant="outline">
            Attendance complete for today
          </Button>
        ) : (
          <Button
            onClick={handleAttendance}
            disabled={!canSubmit}
            className={`h-24 w-full text-lg font-bold ${checkedIn ? '' : 'bg-green-600 hover:bg-green-700'}`}
          >
            {submitting ? (
              <><Loader2 className="mr-2 h-6 w-6 animate-spin" /> Verifying on server…</>
            ) : checkedIn ? (
              <><LogOut className="mr-2 h-6 w-6" /> Check-out</>
            ) : (
              <><LogIn className="mr-2 h-6 w-6" /> Check-in</>
            )}
          </Button>
        )}
        <p className="text-center text-[11px] text-slate-400">
          Your location is requested only during attendance operations. The server verifies your distance from the factory and generates the official timestamp.
        </p>
      </div>
    </div>
  );
}
