import { cookies } from 'next/headers';
import { LEGACY_COOKIE, SESSION_COOKIE, validateCookieSession, validateLegacySession } from '@/lib/session-cookie';

export interface AuthResult {
  authenticated: boolean;
  username?: string;
  role?: 'admin' | 'guest';
}

export async function checkPageAuth(): Promise<AuthResult> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  // Keep an existing page open while its client exchanges the legacy cookie.
  // Ordinary API authorization remains HttpOnly-only.
  const legacy = cookieStore.get(LEGACY_COOKIE)?.value;
  const session = (token ? validateCookieSession(token) : null) ?? (legacy ? validateLegacySession(legacy) : null);
  if (!session) return { authenticated: false };

  return { authenticated: true, username: session.code, role: session.role };
}
