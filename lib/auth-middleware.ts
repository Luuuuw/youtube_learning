import { NextRequest, NextResponse } from 'next/server';
import { isSameOriginRequest, SESSION_COOKIE, validateCookieSession } from '@/lib/session-cookie';

export interface AuthInfo {
  valid: boolean;
  code?: string;
  role?: 'admin' | 'guest';
  mustChangePassword?: boolean;
}

export function verifyAuth(req: NextRequest): AuthInfo {
  if (!isSameOriginRequest(req)) return { valid: false };
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  const session = token ? validateCookieSession(token) : null;
  if (!session) return { valid: false };

  return { valid: true, code: session.code, role: session.role, mustChangePassword: session.mustChangePassword };
}

type AdminAuth =
  | { valid: true; code: string; role: 'admin' }
  | { valid: false; response: NextResponse };

export function verifyAdmin(req: NextRequest): AdminAuth {
  const auth = verifyAuth(req);
  if (!auth.valid || !auth.code) return { valid: false, response: unauthorizedResponse() };
  if (auth.role !== 'admin') return { valid: false, response: forbiddenResponse('需要管理员权限') };
  if (auth.mustChangePassword) return { valid: false, response: forbiddenResponse('请先修改临时密码') };
  return { valid: true, code: auth.code, role: 'admin' };
}

export function unauthorizedResponse(msg = '请先登录') {
  return NextResponse.json({ error: msg }, { status: 401 });
}

export function forbiddenResponse(msg = '无权限') {
  return NextResponse.json({ error: msg }, { status: 403 });
}
