import type { AuthUser } from './types';

export const ACCESS_TOKEN_STORAGE_KEY = 'persynx_access_token';
export const AUTH_USER_STORAGE_KEY = 'persynx_auth_user';

interface JwtPayloadShape {
  userId?: unknown;
  exp?: unknown;
}

function isBrowser(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

function decodeJwtPayload(token: string): JwtPayloadShape | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const base64Url = parts[1];
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    const jsonText = atob(padded);
    const parsed = JSON.parse(jsonText);
    return parsed && typeof parsed === 'object' ? (parsed as JwtPayloadShape) : null;
  } catch {
    return null;
  }
}

export function isTokenExpired(token: string, nowMs = Date.now()): boolean {
  if (!token.trim()) return true;
  const payload = decodeJwtPayload(token);
  if (!payload || typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) {
    return true;
  }
  return nowMs >= payload.exp * 1000;
}

export function getStoredAccessToken(): string | null {
  if (!isBrowser()) return null;
  try {
    const raw = window.localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

export function getValidAccessToken(nowMs = Date.now()): string | null {
  const token = getStoredAccessToken();
  if (!token) return null;
  if (isTokenExpired(token, nowMs)) {
    clearAuthSession();
    return null;
  }
  return token;
}

export function getStoredUser(): AuthUser | null {
  if (!isBrowser()) return null;
  try {
    const raw = window.localStorage.getItem(AUTH_USER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthUser;
    return parsed && typeof parsed.email === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

export function setAuthSession(accessToken: string, user?: AuthUser | null): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, accessToken);
    if (user) {
      window.localStorage.setItem(AUTH_USER_STORAGE_KEY, JSON.stringify(user));
    } else {
      window.localStorage.removeItem(AUTH_USER_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota / restricted mode errors cleanly
  }
}

export function clearAuthSession(): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY);
    window.localStorage.removeItem(AUTH_USER_STORAGE_KEY);
  } catch {
    // Ignore storage errors cleanly
  }
}

export function redirectToLogin(reason?: 'unauthenticated' | 'expired'): void {
  if (!isBrowser()) return;
  const target = reason === 'expired' ? '/login?reason=expired' : '/login';
  if (window.location.pathname !== '/login') {
    window.location.assign(target);
  }
}
