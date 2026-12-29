'use client';

import { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { authFetch, clearLegacyBrowserSession, verifyBrowserSession, withBrowserSessionLock } from '@/lib/auth-fetch';

export type UserRole = 'admin' | 'guest';

interface AuthContextType {
  isAuthenticated: boolean;
  isLoading: boolean;
  role: UserRole | null;
  userCode: string | null;
  displayName: string | null;
  mustChangePassword: boolean;
  loginWithAccount: (username: string, password: string) => Promise<{ success: boolean; error?: string; mustChangePassword?: boolean }>;
  logout: () => Promise<void>;
  clearMustChangePassword: () => void;
  updateDisplayName: (name: string) => Promise<{ success: boolean; error?: string }>;
}

const AuthContext = createContext<AuthContextType>({
  isAuthenticated: false,
  isLoading: true,
  role: null,
  userCode: null,
  displayName: null,
  mustChangePassword: false,
  loginWithAccount: async () => ({ success: false }),
  logout: async () => {},
  clearMustChangePassword: () => {},
  updateDisplayName: async () => ({ success: false }),
});

type SessionProfile = {
  code: string;
  role: UserRole;
  displayName: string | null;
  mustChangePassword: boolean;
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SessionProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const navigating = useRef(false);
  const verifiedAccount = useRef<string | null>(null);
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    let active = true;
    let checking = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const verify = async () => {
      if (checking || navigating.current) return;
      checking = true;
      clearTimeout(retry);
      let verified = false;
      try {
        const response = await verifyBrowserSession();
        if (navigating.current || !active) return;
        if (response.status === 401) {
          verifiedAccount.current = null;
          setSession(null);
          verified = true;
        } else if (response.ok) {
          const profile = await response.json();
          if (!navigating.current && active) {
            const next = profile.valid ? profile as SessionProfile : null;
            if (next && verifiedAccount.current && verifiedAccount.current !== next.code) {
              navigating.current = true;
              window.location.reload();
              return;
            }
            verifiedAccount.current = next?.code ?? null;
            setSession(next);
            verified = true;
          }
        }
      } catch {
        // Keep the last known profile if a background check is interrupted.
      } finally {
        checking = false;
        if (active && !navigating.current) {
          if (verified) setIsLoading(false);
          else retry = setTimeout(verify, 3000);
        }
      }
    };

    void verify();
    window.addEventListener('focus', verify);
    window.addEventListener('ve-unauthorized', verify);
    return () => {
      active = false;
      clearTimeout(retry);
      window.removeEventListener('focus', verify);
      window.removeEventListener('ve-unauthorized', verify);
    };
  }, []);

  useEffect(() => {
    if (isLoading || navigating.current) return;
    if (!session && pathname !== '/login') router.replace('/login');
    if (session?.mustChangePassword && pathname !== '/change-password') router.replace('/change-password');
    if (session && !session.mustChangePassword && pathname === '/login') router.replace('/');
  }, [isLoading, session, pathname, router]);

  const loginWithAccount = useCallback(async (username: string, password: string) => {
    navigating.current = true;
    try {
      const res = await withBrowserSessionLock(() => fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      }));
      const data = await res.json();
      if (!res.ok || !data.success) {
        navigating.current = false;
        return { success: false, error: data.error || '用户名或密码错误' };
      }
      clearLegacyBrowserSession();
      // Reload the app so that cached server pages cannot belong to a previous account.
      window.location.replace(data.mustChangePassword ? '/change-password' : '/');
      return { success: true, mustChangePassword: data.mustChangePassword };
    } catch {
      navigating.current = false;
      return { success: false, error: '网络错误，请重试' };
    }
  }, []);

  const logout = useCallback(async () => {
    if (navigating.current) return;
    navigating.current = true;
    try {
      const response = await withBrowserSessionLock(() => fetch('/api/auth/logout', { method: 'POST' }));
      if (!response.ok) throw new Error('退出失败');
      clearLegacyBrowserSession();
      window.location.replace('/login');
    } catch {
      navigating.current = false;
      window.alert('退出失败，请重试');
    }
  }, []);

  const clearMustChangePassword = useCallback(() => {
    setSession(current => current && { ...current, mustChangePassword: false });
  }, []);

  const updateDisplayName = useCallback(async (name: string) => {
    try {
      const res = await authFetch('/api/user/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: name }),
      });
      const data = await res.json();
      if (data.success && data.displayName) {
        setSession(current => current && { ...current, displayName: data.displayName });
        return { success: true };
      }
      return { success: false, error: data.error || '修改失败' };
    } catch {
      return { success: false, error: '网络错误，请重试' };
    }
  }, []);

  return (
    <AuthContext.Provider value={{
      isAuthenticated: !!session, isLoading,
      role: session?.role ?? null, userCode: session?.code ?? null, displayName: session?.displayName ?? null,
      mustChangePassword: session?.mustChangePassword ?? false,
      loginWithAccount, logout, clearMustChangePassword, updateDisplayName,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
