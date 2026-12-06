'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Cpu, FileSpreadsheet, LogIn, LogOut, ShieldCheck, User } from 'lucide-react';
import {
  clearAuthSession,
  getStoredUser,
  getValidAccessToken,
} from '@/lib/auth';
import type { AuthUser } from '@/lib/types';

interface AppHeaderProps {
  currentUser?: AuthUser | null;
  onLogout?: () => void;
}

export function AppHeader({ currentUser, onLogout }: AppHeaderProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [authenticated, setAuthenticated] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(currentUser ?? null);

  useEffect(() => {
    const token = getValidAccessToken();
    setAuthenticated(Boolean(token));
    setUser(currentUser ?? getStoredUser());
  }, [currentUser, pathname]);

  const handleLogout = () => {
    clearAuthSession();
    setAuthenticated(false);
    setUser(null);
    if (onLogout) {
      onLogout();
    } else {
      router.replace('/login');
    }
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
                  Ingestion UI
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Industrial Product Parser &amp; ERP Sync
              </p>
            </div>
          </Link>

          <nav className="flex items-center gap-1">
            {authenticated && (
              <Link
                href="/upload"
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition ${
                  pathname === '/upload' || pathname === '/'
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                }`}
              >
                <FileSpreadsheet className="h-4 w-4 text-sky-400" />
                Document Upload
              </Link>
            )}
            {!authenticated && (
              <Link
                href="/login"
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition ${
                  pathname === '/login'
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                }`}
              >
                <LogIn className="h-4 w-4 text-sky-400" />
                Login
              </Link>
            )}
          </nav>
        </div>

        <div className="flex items-center gap-3">
          {authenticated ? (
            <>
              <div className="flex items-center gap-2 rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300 ring-1 ring-emerald-500/30">
                <User className="h-3.5 w-3.5" />
                <span>{user?.email ?? 'Authenticated Operator'}</span>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-800 hover:text-white"
              >
                <LogOut className="h-3.5 w-3.5 text-rose-400" />
                Logout
              </button>
            </>
          ) : (
            <div className="flex items-center gap-1.5 rounded-full bg-slate-800 px-3 py-1 text-xs font-medium text-slate-300 ring-1 ring-slate-700">
              <ShieldCheck className="h-3.5 w-3.5 text-sky-400" />
              <span>Sign In Required</span>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
