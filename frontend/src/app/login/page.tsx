'use client';

import { FormEvent, Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  Cpu,
  KeyRound,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { AppHeader } from '@/components/AppHeader';
import {
  AUTH_API_BASE_URL,
  ApiRequestError,
  loginWithPassword,
} from '@/lib/api';
import { getValidAccessToken, setAuthSession } from '@/lib/auth';

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const reason = searchParams.get('reason');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  useEffect(() => {
    const existingToken = getValidAccessToken();
    if (existingToken) {
      router.replace('/upload');
      return;
    }

    if (reason === 'expired') {
      setSessionNotice('Your session expired or was rejected (HTTP 401). Please sign in again.');
    }
  }, [reason, router]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSessionNotice(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMessage('Please enter both your email address and password.');
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await loginWithPassword({
        email: trimmedEmail,
        password,
      });

      if (!response?.accessToken) {
        setErrorMessage(
          'Authentication succeeded without returning an accessToken field.'
        );
        return;
      }

      setAuthSession(response.accessToken, response.user);
      router.replace('/upload');
    } catch (err) {
      if (err instanceof ApiRequestError) {
        if (err.isNetworkError || err.status === 0) {
          setErrorMessage(
            `Cannot reach the authentication backend at ${AUTH_API_BASE_URL}. Ensure the backend server is running.`
          );
        } else if (err.status === 401) {
          setErrorMessage(err.message || 'Invalid email or password.');
        } else if (err.status === 404) {
          setErrorMessage(
            `Login endpoint POST /api/v1/auth/login was not found at ${AUTH_API_BASE_URL}. Confirm Person A's auth backend is running or set NEXT_PUBLIC_AUTH_API_URL.`
          );
        } else if (err.payload?.issues?.length) {
          const details = err.payload.issues
            .map((issue) => `${issue.path || 'field'}: ${issue.message}`)
            .join('; ');
          setErrorMessage(`${err.message} (${details})`);
        } else {
          setErrorMessage(err.message || 'Sign in failed.');
        }
      } else {
        setErrorMessage('An unexpected error occurred while signing in.');
      }
    } finally {
      setIsSubmitting(false);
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
                <span>Auth Target</span>
              </div>
              <p className="mt-1.5 break-all font-mono-code text-[11px] text-slate-400">
                {AUTH_API_BASE_URL}/api/v1/auth/login
              </p>
            </div>
          </div>

          <div className="p-8 md:col-span-3">
            <div className="mb-6">
              <h2 className="text-lg font-semibold text-slate-900">
                Operator Sign In
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Authenticate via Person A&apos;s account endpoint to open the ingestion workspace.
              </p>
            </div>

            {sessionNotice && (
              <div
                role="status"
                className="mb-5 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <p>{sessionNotice}</p>
              </div>
            )}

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
                  disabled={isSubmitting}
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
                  disabled={isSubmitting}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 disabled:bg-slate-50 disabled:text-slate-500"
                />
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSubmitting ? (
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

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-100 text-sm text-slate-600">
          Loading sign-in portal...
        </div>
      }
    >
      <LoginFormContent />
    </Suspense>
  );
}
