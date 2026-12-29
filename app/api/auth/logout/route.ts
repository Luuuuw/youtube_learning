import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/lib/auth-service';
import { clearSessionCookie, isSameOriginRequest, LEGACY_COOKIE, SESSION_COOKIE, validateLegacySession } from '@/lib/session-cookie';

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json({ error: '请求来源无效' }, { status: 403 });
  }

  const token = req.cookies.get(SESSION_COOKIE)?.value;
  const legacy = req.cookies.get(LEGACY_COOKIE)?.value;
  const loggedOut = token ? AuthService.cleanupInvalidSession(token, true) : false;
  const legacyLoggedOut = legacy && validateLegacySession(legacy)
    ? AuthService.cleanupInvalidSession(legacy, true)
    : false;
  const response = NextResponse.json({ success: true, loggedOut: loggedOut || legacyLoggedOut }, { headers: { 'Cache-Control': 'no-store' } });
  clearSessionCookie(req, response);
  return response;
}
