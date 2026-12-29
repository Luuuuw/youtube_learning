import { NextRequest } from 'next/server';
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/auth-service', () => ({
  AuthService: {
    validateSession: vi.fn(),
    cleanupInvalidSession: vi.fn(),
  },
}));

import { verifyAuth, verifyAdmin, unauthorizedResponse, forbiddenResponse } from '@/lib/auth-middleware';
import { AuthService } from '@/lib/auth-service';

function mockRequest(cookie?: string) {
  return new NextRequest('https://test.example/api/test', {
    headers: cookie ? { Cookie: `ve-session=${cookie}` } : {},
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('verifyAuth', () => {
  it('阻止跨站写请求', () => {
    const req = new NextRequest('https://test.example/api/test', {
      method: 'POST',
      headers: { Cookie: 've-session=active', Origin: 'https://other.example' },
    });
    expect(verifyAuth(req).valid).toBe(false);
    expect(AuthService.validateSession).not.toHaveBeenCalled();
  });

  it('只接受实际循环地址的同源写请求', () => {
    vi.mocked(AuthService.validateSession).mockReturnValue({
      valid: true,
      session: { cookieAuth: true, createdAt: Date.now(), code: 'member', role: 'guest' },
    });
    const send = (origin: string) => verifyAuth(new NextRequest('http://127.0.0.1:3011/api/test', {
      method: 'POST',
      headers: { Host: '127.0.0.1:3011', Cookie: 've-session=active', Origin: origin },
    }));
    expect(send('http://127.0.0.1:3011').valid).toBe(true);
    expect(send('http://127.0.0.1:3012').valid).toBe(false);
    expect(send('http://localhost:3011').valid).toBe(false);
  });

  it('旧格式会话不能作为新版 Cookie 使用', () => {
    vi.mocked(AuthService.validateSession).mockReturnValue({
      valid: true,
      session: { createdAt: Date.now(), code: 'member', role: 'guest' },
    });
    expect(verifyAuth(mockRequest('legacy')).valid).toBe(false);
  });

  it('无会话 Cookie 返回 invalid', () => {
    const result = verifyAuth(mockRequest());
    expect(result.valid).toBe(false);
  });

  it('空会话 Cookie 返回 invalid', () => {
    const result = verifyAuth(mockRequest(''));
    expect(result.valid).toBe(false);
  });

  it('有效 token 返回 valid + 用户信息', () => {
    vi.mocked(AuthService.validateSession).mockReturnValue({
      valid: true,
      session: { cookieAuth: true, createdAt: Date.now(), code: 'admin1', role: 'admin' },
      shouldDelete: false,
    });

    const result = verifyAuth(mockRequest('valid_token'));
    expect(result.valid).toBe(true);
    expect(result.code).toBe('admin1');
    expect(result.role).toBe('admin');
  });

  it('无效 token 返回 invalid 且不清理', () => {
    vi.mocked(AuthService.validateSession).mockReturnValue({
      valid: false,
      shouldDelete: false,
    });

    const result = verifyAuth(mockRequest('bad_token'));
    expect(result.valid).toBe(false);
    expect(AuthService.cleanupInvalidSession).not.toHaveBeenCalled();
  });

  it('过期 token 返回 invalid 并清理', () => {
    vi.mocked(AuthService.validateSession).mockReturnValue({
      valid: false,
      session: { cookieAuth: true, createdAt: 0, code: 'u1', role: 'guest' },
      shouldDelete: true,
    });

    const result = verifyAuth(mockRequest('expired_token'));
    expect(result.valid).toBe(false);
    expect(AuthService.cleanupInvalidSession).toHaveBeenCalledWith('expired_token');
  });

  it('从 Cookie 读取会话', () => {
    vi.mocked(AuthService.validateSession).mockReturnValue({
      valid: true,
      session: { cookieAuth: true, createdAt: Date.now(), code: 'u1', role: 'guest' },
      shouldDelete: false,
    });

    verifyAuth(mockRequest('abc123'));
    expect(AuthService.validateSession).toHaveBeenCalledWith('abc123');
  });
});

function assertDenied(result: ReturnType<typeof verifyAdmin>, status: number) {
  expect(result.valid).toBe(false);
  if (result.valid) throw new Error('Expected admin authorization to be denied');
  expect(result.response.status).toBe(status);
}

describe('verifyAdmin', () => {
  it('要求修改临时密码的管理员暂不能使用后台', () => {
    vi.mocked(AuthService.validateSession).mockReturnValue({
      valid: true,
      session: { cookieAuth: true, createdAt: Date.now(), code: 'pending', role: 'admin', mustChangePassword: true },
    });
    assertDenied(verifyAdmin(mockRequest('pending_token')), 403);
  });

  it('未认证时返回 invalid', () => {
    vi.mocked(AuthService.validateSession).mockReturnValue({
      valid: false,
      shouldDelete: false,
    });

    const result = verifyAdmin(mockRequest('some_token'));
    assertDenied(result, 401);
  });

  it('guest 角色返回 invalid', () => {
    vi.mocked(AuthService.validateSession).mockReturnValue({
      valid: true,
      session: { cookieAuth: true, createdAt: Date.now(), code: 'guest1', role: 'guest' },
      shouldDelete: false,
    });

    const result = verifyAdmin(mockRequest('guest_token'));
    assertDenied(result, 403);
  });

  it('admin 角色返回 valid', () => {
    vi.mocked(AuthService.validateSession).mockReturnValue({
      valid: true,
      session: { cookieAuth: true, createdAt: Date.now(), code: 'admin1', role: 'admin' },
      shouldDelete: false,
    });

    const result = verifyAdmin(mockRequest('admin_token'));
    expect(result).toEqual({ valid: true, role: 'admin', code: 'admin1' });
  });
});

describe('unauthorizedResponse / forbiddenResponse', () => {
  it('unauthorizedResponse 返回 401', () => {
    const res = unauthorizedResponse();
    expect(res.status).toBe(401);
  });

  it('forbiddenResponse 返回 403', () => {
    const res = forbiddenResponse();
    expect(res.status).toBe(403);
  });

  it('自定义消息', async () => {
    const res = unauthorizedResponse('请重新登录');
    const body = await res.json();
    expect(body.error).toBe('请重新登录');
  });
});
