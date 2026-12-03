'use client';

import { FormEvent, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Clock, Cpu, Info, KeyRound } from 'lucide-react';
import { AppHeader } from '@/components/AppHeader';

const AUTH_API_URL = process.env.NEXT_PUBLIC_AUTH_API_URL?.replace(/\/+$/, '') || '';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!AUTH_API_URL) {
      setNotice(
        'Authentication backend integration is pending. Person A has not yet provided or deployed the authentication API endpoint.'
      );
      return;
    }

    setNotice(
      `Configured auth target (${AUTH_API_URL}) is ready for Person A's finalized auth contract.`
    );
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-100">
      <AppHeader />

      <main className="mx-auto flex w-full max-w-5xl flex-1 items-center justify-center px-4 py-12 sm:px-6">
        <div className="grid w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg md:grid-cols-5">
          {/* Left Industrial Context Panel */}
          <div className="flex flex-col justify-between bg-slate-950 p-8 text-slate-100 md:col-span-2">
            <div>
              <div className="mb-6 flex h-11 w-11 items-center justify-center rounded-xl bg-sky-500/15 ring-1 ring-sky-400/30">
                <Cpu className="h-6 w-6 text-sky-400" />
              </div>
              <h1 className="text-xl font-semibold tracking-tight text-white">
                Persynx Operator Portal
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">
                Sign in once Person A&apos;s authentication service is integrated to
                persist batches and run ERP duplicate checks.
              </p>
            </div>

            <div className="mt-8 rounded-xl border border-slate-800 bg-slate-900/90 p-4 text-xs">
              <div className="flex items-center gap-2 font-semibold text-amber-300">
                <Clock className="h-4 w-4 shrink-0" />
                <span>Integration Status: Pending Person A</span>
              </div>
              <p className="mt-1.5 leading-relaxed text-slate-400">
                Authentication, database persistence, and duplicate-checking APIs are
                owned by Person A and are not yet connected.
              </p>
            </div>
          </div>

          {/* Right Login Form */}
          <div className="p-8 md:col-span-3">
            <div className="mb-6">
              <h2 className="text-lg font-semibold text-slate-900">
                Operator Sign In
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Frontend login form prepared for Person A&apos;s authentication contract.
              </p>
            </div>

            {notice && (
              <div className="mb-5 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div>
                  <p className="font-semibold">Backend Integration Pending</p>
                  <p className="mt-0.5 text-amber-900">{notice}</p>
                </div>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="email"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Work Email or Username
                </label>
                <input
                  id="email"
                  type="text"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="operator@persynx.io"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                />
              </div>

              <div>
                <label
                  htmlFor="password"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Password
                </label>
                <input
                  id="password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                />
              </div>

              <button
                type="submit"
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-slate-800"
              >
                <KeyRound className="h-4 w-4 text-sky-400" />
                Sign In (Pending Backend Integration)
              </button>
            </form>

            <div className="mt-6 border-t border-slate-200 pt-5">
              <Link
                href="/upload"
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
              >
                Open Document Upload &amp; Parser Workspace
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
