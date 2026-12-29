import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/lib/auth-service';
import { clearLegacySessionCookie, isSameOriginRequest, LEGACY_COOKIE, SESSION_COOKIE, setSessionCookie, validateCookieSession } from '@/lib/session-cookie';
import { getUserByUsername } from '@/lib/user-db';

const headers = { 'Cache-Control': 'no-store' };

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) return NextResponse.json({ valid: false }, { status: 403, headers });

  let token = req.cookies.get(SESSION_COOKIE)?.value;
  let session = token ? validateCookieSession(token) : null;
  let replaced = false;
  if (!session) {
    const legacyCookie = req.cookies.get(LEGACY_COOKIE)?.value;
    const body = await req.json().catch(() => null) as { legacyToken?: unknown } | null;
    const stored = typeof body?.legacyToken === 'string' ? body.legacyToken : undefined;
    try {
      const exchange = (legacy?: string) => legacy && /^[0-9a-f]{64}$/.test(legacy)
        ? AuthService.rotateLegacySession(legacy)
        : null;
      const rotated = exchange(legacyCookie) ?? (stored !== legacyCookie ? exchange(stored) : null);
      if (rotated) {
        token = rotated.token;
        session = rotated.session;
        replaced = true;
      }
    } catch {
      return NextResponse.json({ valid: false }, { status: 503, headers });
    }
  }

  if (!session || !token) {
    // A response from a stale tab must not clear a newer cookie.
    return NextResponse.json({ valid: false }, { status: 401, headers });
  }

  const user = getUserByUsername(session.code);
  const response = NextResponse.json({
    valid: true,
    role: session.role,
    code: session.code,
    displayName: user?.displayName || null,
    mustChangePassword: !!session.mustChangePassword,
  }, { headers });
  if (replaced) {
    setSessionCookie(req, response, token);
  } else if (AuthService.shouldRefreshSession(session)) {
    try {
      AuthService.refreshSession(session);
    } catch {
      return NextResponse.json({ valid: false }, { status: 503, headers });
    }
    setSessionCookie(req, response, token);
  } else {
    clearLegacySessionCookie(req, response);
  }
  return response;
}
