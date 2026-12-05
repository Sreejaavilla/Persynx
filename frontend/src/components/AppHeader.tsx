'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Cpu, FileSpreadsheet, LogIn, LogOut } from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';

export function AppHeader() {
  const pathname = usePathname();
  const { isAuthenticated, user, logout } = useAuth();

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
                  Parser UI
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Industrial Product Parser &amp; ERP Sync
              </p>
            </div>
          </Link>

          <nav className="flex items-center gap-1">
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
            {isAuthenticated ? (
              <button
                type="button"
                onClick={logout}
                className="flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium text-slate-300 transition hover:bg-slate-900 hover:text-white"
              >
                <LogOut className="h-4 w-4 text-slate-400" />
                Logout
              </button>
            ) : (
              <Link
                href="/login"
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition ${
                  pathname === '/login'
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                }`}
              >
                <LogIn className="h-4 w-4 text-slate-400" />
                Login
              </Link>
            )}
          </nav>
        </div>

        {isAuthenticated && user && (
          <div className="rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300 ring-1 ring-emerald-500/30">
            Signed in as {user.name}
          </div>
        )}
      </div>
    </header>
  );
}
