'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function HomePage() {
  const router = useRouter();

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mode = localStorage.getItem('persynx_auth_mode');
    if (mode === 'authenticated' || mode === 'standalone') {
      router.replace('/upload');
    } else {
      router.replace('/login');
    }
  }, [router]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 text-sm text-slate-600">
      Loading Persynx workspace...
    </div>
  );
}
