'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Cpu, FileSpreadsheet, LogIn, LogOut, ShieldCheck, Unplug } from 'lucide-react';
import type { IntegrationStatus } from '@/lib/api';

interface AppHeaderProps {
  integrationStatus: IntegrationStatus | null;
  authMode: 'authenticated' | 'standalone' | null;
  userEmail: string | null;
  onSignOut?: () => void;
}

export function AppHeader({
  integrationStatus,
  authMode,
  userEmail,
  onSignOut,
}: AppHeaderProps) {
  const pathname = usePathname();
  const router = useRouter();

  const handleSignOut = () => {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('persynx_auth_token');
      localStorage.removeItem('persynx_auth_mode');
      localStorage.removeItem('persynx_user_email');
    }
    if (onSignOut) onSignOut();
    router.push('/login');
  };

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950 text-slate-100 shadow-sm">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-6">
          <Link href="/upload" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-500/15 ring-1 ring-sky-400/40">
              <Cpu className="h-5 w-5 text-sky-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-semibold tracking-tight text-white">
                  Persynx
                </span>
                <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-sky-300 ring-1 ring-slate-700">
                  Ingestion v1.0
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Industrial Product Parser &amp; ERP Sync
              </p>
            </div>
          </Link>

          <nav className="hidden items-center gap-1 md:flex">
            <Link
              href="/upload"
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition ${
                pathname === '/upload' || pathname === '/'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-300 hover:bg-slate-900 hover:text-white'
              }`}
            >
              <FileSpreadsheet className="h-4 w-4 text-sky-400" />
              Document Ingestion
            </Link>
            <Link
              href="/login"
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition ${
                pathname === '/login'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-300 hover:bg-slate-900 hover:text-white'
              }`}
            >
              <LogIn className="h-4 w-4 text-slate-400" />
              Authentication
            </Link>
          </nav>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {integrationStatus && (
            <div
              title={integrationStatus.message}
              className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ${
                integrationStatus.configured && integrationStatus.reachable
                  ? 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/30'
                  : 'bg-amber-500/10 text-amber-300 ring-amber-500/30'
              }`}
            >
              {integrationStatus.configured && integrationStatus.reachable ? (
                <ShieldCheck className="h-3.5 w-3.5" />
              ) : (
                <Unplug className="h-3.5 w-3.5" />
              )}
              <span>
                {integrationStatus.configured && integrationStatus.reachable
                  ? 'Person A ERP Connected'
                  : 'Standalone Parser Mode'}
              </span>
            </div>
          )}

          {authMode && (
            <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1 text-xs text-slate-300">
              <span className="truncate max-w-[160px]">
                {authMode === 'authenticated'
                  ? userEmail || 'ERP Operator'
                  : 'Local Preview Session'}
              </span>
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-1 text-slate-400 hover:text-white"
                title="Switch account / sign out"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
