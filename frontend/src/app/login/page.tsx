'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  Cpu,
  KeyRound,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { AppHeader } from '@/components/AppHeader';
import { useAuth } from '@/components/AuthProvider';
import { API_BASE_URL } from '@/lib/api';

export default function LoginPage() {
  const router = useRouter();
  const { isAuthenticated, isLoading, login } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (isAuthenticated) {
      router.replace('/upload');
    }
  }, [isAuthenticated, router]);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMessage(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMessage('Please enter both your email address and password.');
      return;
    }

    try {
      await login(trimmedEmail, password);
      router.replace('/upload');
    } catch (error) {
      if (error instanceof TypeError) {
        setErrorMessage(
          `Cannot reach the authentication backend at ${API_BASE_URL}. Confirm the backend server is running.`
        );
      } else if (error instanceof Error) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage('An unexpected error occurred while signing in.');
      }
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-100">
      <AppHeader />

      <main className="mx-auto flex w-full max-w-5xl flex-1 items-center justify-center px-4 py-12 sm:px-6">
        <div className="grid w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg md:grid-cols-5">
          <div className="flex flex-col justify-between bg-slate-950 p-8 text-slate-100 md:col-span-2">
            <div>
              <div className="mb-6 flex h-11 w-11 items-center justify-center rounded-xl bg-sky-500/15 ring-1 ring-sky-400/30">
                <Cpu className="h-6 w-6 text-sky-400" />
              </div>
              <h1 className="text-xl font-semibold tracking-tight text-white">
                Persynx Operator Portal
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">
                Sign in with your Persynx operator credentials to upload Excel or PDF
                catalogs, map columns, and run ERP batch duplicate detection.
              </p>
            </div>

            <div className="mt-8 rounded-xl border border-slate-800 bg-slate-900/90 p-4 text-xs">
              <div className="flex items-center gap-2 font-semibold text-sky-300">
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>In-Memory Session Security</span>
              </div>
              <p className="mt-1.5 leading-relaxed text-slate-400">
                Sessions remain in application memory while this tab is open via{' '}
                <span className="break-all font-mono-code text-[11px] text-slate-300">
                  {API_BASE_URL}/api/v1/auth/login
                </span>
              </p>
            </div>
          </div>

          <div className="p-8 md:col-span-3">
            <div className="mb-6">
              <h2 className="text-lg font-semibold text-slate-900">
                Operator Sign In
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Use your operator account credentials to open the ingestion workspace.
              </p>
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="mb-5 flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <div>
                  <p className="font-semibold">Sign-In Error</p>
                  <p className="mt-0.5 text-rose-800">{errorMessage}</p>
                </div>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="email"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Work Email
                </label>
                <input
                  id="email"
                  type="email"
                  autoComplete="email"
                  required
                  disabled={isLoading}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="operator@persynx.io"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 disabled:bg-slate-50 disabled:text-slate-500"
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
                  autoComplete="current-password"
                  required
                  disabled={isLoading}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 disabled:bg-slate-50 disabled:text-slate-500"
                />
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
                    Signing In...
                  </>
                ) : (
                  <>
                    <KeyRound className="h-4 w-4 text-sky-400" />
                    Sign In
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
}
