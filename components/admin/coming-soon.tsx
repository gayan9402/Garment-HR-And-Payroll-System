'use client';

import { Card, CardContent } from '@/components/ui/card';
import { Construction } from 'lucide-react';

export default function ComingSoonPage({ title, description }: { title: string; description: string }) {
  return (
    <div className="flex items-center justify-center py-20">
      <Card className="max-w-md border-slate-200 text-center shadow-sm">
        <CardContent className="pt-10 pb-10">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-500">
            <Construction className="h-7 w-7" />
          </div>
          <h2 className="text-lg font-bold text-slate-900">{title}</h2>
          <p className="mt-2 text-sm text-slate-500">{description}</p>
          <p className="mt-4 text-xs text-slate-400">This module will be delivered in an upcoming phase.</p>
        </CardContent>
      </Card>
    </div>
  );
}
