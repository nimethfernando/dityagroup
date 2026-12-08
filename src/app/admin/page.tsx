'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';

export default function AdminRootPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/admin/inquiries');
  }, [router]);

  return (
    <div className="min-h-screen bg-[#030F0E] flex flex-col items-center justify-center text-gray-300 space-y-3">
      <Loader2 className="w-7 h-7 animate-spin text-[#059669]" />
      <p className="text-xs font-semibold tracking-wider uppercase">
        Loading Executive Portal...
      </p>
    </div>
  );
}
