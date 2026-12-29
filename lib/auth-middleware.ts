import { NextRequest, NextResponse } from 'next/server';
import { AuthService } from '@/lib/auth-service';

export interface AuthInfo {
  valid: boolean;
  code?: string;
  role?: 'admin' | 'guest';
  mustChangePassword?: boolean;
}

export function verifyAuth(req: NextRequest): AuthInfo {
  const token = /^Bearer (\S+)$/.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!token) return { valid: false };
  const result = AuthService.validateSession(token);

  if (!result.valid) {
    if (result.shouldDelete) {
      AuthService.cleanupInvalidSession(token);
    }
    return { valid: false };
  }

  const session = result.session!;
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
