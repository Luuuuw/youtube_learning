import type { NextRequest, NextResponse } from 'next/server';
import { AUTH_CONSTANTS } from '@/lib/auth-constants';
import { AuthService } from '@/lib/auth-service';

export const SESSION_COOKIE = 've-session';
export const LEGACY_COOKIE = 've-session-token';

function cookieOptions(req: NextRequest) {
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(req.nextUrl.hostname);
  return {
    httpOnly: true,
    secure: !local || req.nextUrl.protocol === 'https:' || !!process.env.RENDER_EXTERNAL_URL,
    sameSite: 'lax' as const,
    path: '/',
  };
}

export function clearLegacySessionCookie(req: NextRequest, response: NextResponse) {
  if (req.cookies.has(LEGACY_COOKIE)) {
    response.cookies.set(LEGACY_COOKIE, '', { ...cookieOptions(req), maxAge: 0 });
  }
}

export function setSessionCookie(req: NextRequest, response: NextResponse, token: string) {
  response.cookies.set(SESSION_COOKIE, token, { ...cookieOptions(req), maxAge: AUTH_CONSTANTS.SESSION_COOKIE_MAX_AGE });
  clearLegacySessionCookie(req, response);
}

export function clearSessionCookie(req: NextRequest, response: NextResponse) {
  response.cookies.set(SESSION_COOKIE, '', { ...cookieOptions(req), maxAge: 0 });
  clearLegacySessionCookie(req, response);
}

export function validateCookieSession(token: string) {
  const result = AuthService.validateSession(token);
  if (!result.valid || !result.session?.cookieAuth) {
    if (result.shouldDelete) AuthService.cleanupInvalidSession(token);
    return null;
  }
  return result.session;
}

export function validateLegacySession(token: string) {
  const result = AuthService.validateSession(token);
  return result.valid && !result.session?.cookieAuth ? result.session ?? null : null;
}

export function isSameOriginRequest(req: NextRequest) {
  const fetchSite = req.headers.get('sec-fetch-site');
  if (fetchSite === 'cross-site' || fetchSite === 'same-site') return false;
  if (req.method === 'GET' || req.method === 'HEAD') return true;

  // NextURL canonicalizes loopback IPs to localhost. Browsers send the actual host in Origin.
  const host = req.headers.get('host');
  const loopback = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;
  const target = req.nextUrl.hostname === 'localhost' && host && loopback.test(host)
    ? req.nextUrl.protocol + '//' + host.toLowerCase()
    : req.nextUrl.origin;
  const origin = req.headers.get('origin');
  if (origin !== null) {
    return origin === target || origin === process.env.RENDER_EXTERNAL_URL;
  }
  const referer = req.headers.get('referer');
  if (referer) {
    try {
      const source = new URL(referer).origin;
      return source === target || source === process.env.RENDER_EXTERNAL_URL;
    } catch {
      return false;
    }
  }
  return fetchSite === 'same-origin';
}
