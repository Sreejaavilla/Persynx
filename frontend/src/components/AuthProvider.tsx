'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useRouter } from 'next/navigation';
import { API_BASE_URL, setUnauthorizedHandler } from '@/lib/api';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  createdAt?: string;
}

interface AuthContextValue {
  accessToken: string | null;
  user: AuthUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
}

interface LoginErrorPayload {
  error?: {
    message?: string;
    issues?: Array<{ path?: string; message?: string }>;
  };
}

const AuthContext = createContext<AuthContextValue | null>(null);

function getLoginErrorMessage(
  status: number,
  payload: LoginErrorPayload
): string {
  if (status === 401) return 'Invalid email or password.';

  const issues = payload.error?.issues;
  if (status === 400 && issues?.length) {
    return `Please correct the following: ${issues
      .map((issue) => issue.message)
      .filter(Boolean)
      .join(' ')}`;
  }

  if (status === 400) return 'Please enter a valid email address and password.';
  if (status >= 500) return 'Unable to sign in right now. Please try again.';
  return payload.error?.message || `Sign in failed (HTTP ${status}).`;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const clearSession = useCallback(() => {
    setAccessToken(null);
    setUser(null);
  }, []);

  useEffect(() => {
    const unregister = setUnauthorizedHandler(() => {
      clearSession();
      router.replace('/login');
    });
    return unregister;
  }, [clearSession, router]);

  const login = useCallback(
    async (email: string, password: string) => {
      setIsLoading(true);
      try {
        const response = await fetch(`${API_BASE_URL}/api/v1/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
        });

        const payload: unknown = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(
            getLoginErrorMessage(
              response.status,
              payload && typeof payload === 'object'
                ? (payload as LoginErrorPayload)
                : {}
            )
          );
        }

        if (
          !payload ||
          typeof payload !== 'object' ||
          !('success' in payload) ||
          payload.success !== true ||
          !('accessToken' in payload) ||
          typeof payload.accessToken !== 'string' ||
          !('user' in payload) ||
          !payload.user ||
          typeof payload.user !== 'object' ||
          !('id' in payload.user) ||
          typeof payload.user.id !== 'string' ||
          !('email' in payload.user) ||
          typeof payload.user.email !== 'string' ||
          !('name' in payload.user) ||
          (typeof payload.user.name !== 'string' &&
            payload.user.name !== null)
        ) {
          throw new Error('The authentication server returned an invalid response.');
        }

        const authenticatedUser: AuthUser = {
          id: payload.user.id,
          email: payload.user.email,
          name:
            typeof payload.user.name === 'string'
              ? payload.user.name
              : payload.user.email,
          ...('createdAt' in payload.user &&
          typeof payload.user.createdAt === 'string'
            ? { createdAt: payload.user.createdAt }
            : {}),
        };
        setAccessToken(payload.accessToken);
        setUser(authenticatedUser);
      } catch (error) {
        if (error instanceof Error) throw error;
        throw new Error('Unable to sign in. Please try again.');
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  const logout = useCallback(() => {
    clearSession();
    router.replace('/login');
  }, [clearSession, router]);

  const value = useMemo(
    () => ({
      accessToken,
      user,
      isAuthenticated: Boolean(accessToken && user),
      isLoading,
      login,
      logout,
    }),
    [accessToken, user, isLoading, login, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider.');
  }
  return context;
}
