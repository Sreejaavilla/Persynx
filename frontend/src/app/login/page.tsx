'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowRight,
  Cpu,
  KeyRound,
  Loader2,
  ShieldCheck,
  Unplug,
} from 'lucide-react';
import { AppHeader } from '@/components/AppHeader';
import {
  ApiRequestError,
  getIntegrationStatus,
  IntegrationStatus,
  loginWithPersonA,
} from '@/lib/api';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [integrationStatus, setIntegrationStatus] = useState<IntegrationStatus | null>(null);

  useEffect(() => {
    getIntegrationStatus()
      .then(setIntegrationStatus)
      .catch(() =>
        setIntegrationStatus({
          configured: false,
          reachable: false,
          base_url: null,
          message: 'Backend parser service is offline or unreachable.',
        })
      );
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsSubmitting(true);

    try {
      const result = await loginWithPersonA({ email, password });
      if (typeof window !== 'undefined') {
        if (result.token) {
          localStorage.setItem('persynx_auth_token', result.token);
        }
        localStorage.setItem('persynx_auth_mode', 'authenticated');
        localStorage.setItem('persynx_user_email', email);
      }
      router.push('/upload');
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg('Unable to connect to authentication service.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleStandaloneMode = () => {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('persynx_auth_token');
      localStorage.setItem('persynx_auth_mode', 'standalone');
      localStorage.setItem('persynx_user_email', 'Standalone Parser Operator');
    }
    router.push('/upload');
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-100">
      <AppHeader
        integrationStatus={integrationStatus}
        authMode={null}
        userEmail={null}
      />

      <main className="mx-auto flex w-full max-w-5xl flex-1 items-center justify-center px-4 py-12 sm:px-6">
        <div className="grid w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg md:grid-cols-5">
          {/* Left Industrial Context Panel */}
          <div className="flex flex-col justify-between bg-slate-950 p-8 text-slate-100 md:col-span-2">
            <div>
              <div className="mb-6 flex h-11 w-11 items-center justify-center rounded-xl bg-sky-500/15 ring-1 ring-sky-400/30">
                <Cpu className="h-6 w-6 text-sky-400" />
              </div>
              <h1 className="text-xl font-semibold tracking-tight text-white">
                Persynx Ingestion Portal
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">
                Sign in with your Person A ERP credentials to upload Excel BOMs and PDF
                supplier catalogs, validate part schemas, and queue batches for duplicate
                checking.
              </p>
            </div>

            <div className="mt-8 rounded-xl border border-slate-800 bg-slate-900/90 p-4 text-xs">
              <div className="flex items-center gap-2 font-semibold text-slate-200">
                {integrationStatus?.configured && integrationStatus.reachable ? (
                  <>
                    <ShieldCheck className="h-4 w-4 text-emerald-400" />
                    <span>Auth Service Connected</span>
                  </>
                ) : (
                  <>
                    <Unplug className="h-4 w-4 text-amber-400" />
                    <span>Person A Auth Adapter Status</span>
                  </>
                )}
              </div>
              <p className="mt-1.5 leading-relaxed text-slate-400">
                {integrationStatus?.message ?? 'Checking /integration/status...'}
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
                Authenticates against Person A&apos;s <code className="font-mono-code">POST /auth/login</code> endpoint.
              </p>
            </div>

            {errorMsg && (
              <div className="mb-5 flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <div>
                  <p className="font-semibold">Sign-In Notice</p>
                  <p className="mt-0.5 text-rose-800">{errorMsg}</p>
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
                disabled={isSubmitting}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-slate-800 disabled:opacity-60"
              >
                {isSubmitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <KeyRound className="h-4 w-4 text-sky-400" />
                )}
                Sign In to Persynx
              </button>
            </form>

            <div className="my-6 flex items-center gap-3">
              <div className="h-px flex-1 bg-slate-200" />
              <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                Or when Person A backend is offline
              </span>
              <div className="h-px flex-1 bg-slate-200" />
            </div>

            <button
              type="button"
              onClick={handleStandaloneMode}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
            >
              Continue in Standalone Parser Mode (No ERP Sync)
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
