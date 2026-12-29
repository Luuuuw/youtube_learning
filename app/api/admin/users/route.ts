import { verifyAdmin } from '@/lib/auth-middleware';
import { NextRequest, NextResponse } from 'next/server';
import { updateUserSessionsRole, invalidateUserSessions } from '@/lib/auth-sessions';
import { AuthService } from '@/lib/auth-service';
import { createUser, getAllUsers, getIssuanceLogs, resetUserPassword, deleteUser, updateUserRole, toggleUserDisabled, batchCreateUsers, getAuditLogs, getLoginLogs } from '@/lib/user-db';

export async function GET(req: NextRequest) {
  const admin = verifyAdmin(req);
  if (!admin.valid) return admin.response;

  const url = new URL(req.url);
  const search = url.searchParams.get('search') || '';
  const tab = url.searchParams.get('tab') || 'users';

  if (tab === 'audit') {
    return NextResponse.json({ auditLogs: getAuditLogs(200) });
  }
  if (tab === 'logins') {
    return NextResponse.json({ loginLogs: getLoginLogs(200) });
  }
  if (tab === 'sessions') {
    return NextResponse.json({ sessions: AuthService.listActiveSessions() }, { headers: { 'Cache-Control': 'no-store' } });
  }

  let users = getAllUsers().map(u => ({
    id: u.id,
    username: u.username,
    displayName: u.displayName || null,
    role: u.role,
    disabled: u.disabled,
    mustChangePassword: u.mustChangePassword,
    tempPasswordUsed: u.tempPasswordUsed,
    passwordChangedAt: u.passwordChangedAt,
    createdAt: u.createdAt,
    createdBy: u.createdBy,
  }));

  if (search) {
    const q = search.toLowerCase();
    users = users.filter(u =>
      u.username.toLowerCase().includes(q) ||
      u.role.includes(q) ||
      (u.displayName && u.displayName.toLowerCase().includes(q)),
    );
  }

  return NextResponse.json({
    users,
    logs: getIssuanceLogs(),
  });
}

export async function POST(req: NextRequest) {
  const admin = verifyAdmin(req);
  if (!admin.valid) return admin.response;
  try {
    const body = await req.json();

    if (body.batch && Array.isArray(body.usernames)) {
      const results = batchCreateUsers(body.usernames, body.role === 'admin' ? 'admin' : 'guest', admin.code);
      return NextResponse.json({ success: true, batch: true, results: results.results });
    }

    const { username, role } = body;
    if (!username || typeof username !== 'string') {
      return NextResponse.json({ error: '请输入用户名' }, { status: 400 });
    }
    if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
      return NextResponse.json({ error: '用户名需3-20位，仅限字母数字下划线' }, { status: 400 });
    }
    const result = createUser(username, role === 'admin' ? 'admin' : 'guest', admin.code);
    return NextResponse.json({ success: true, username: result.user.username, tempPassword: result.tempPassword });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : '创建失败';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

export async function PUT(req: NextRequest) {
  const admin = verifyAdmin(req);
  if (!admin.valid) return admin.response;
  try {
    const body = await req.json();
    const { action } = body;

    if (action === 'changeRole') {
      const result = updateUserRole(body.username, body.newRole, admin.code);
      if (!result.success) return NextResponse.json({ error: result.error }, { status: 400 });
      updateUserSessionsRole(body.username, body.newRole);
      return NextResponse.json({ success: true });
    }

    if (action === 'toggleDisabled') {
      const result = toggleUserDisabled(body.username, admin.code);
      if (!result.success) return NextResponse.json({ error: result.error }, { status: 400 });
      if (result.disabled) {
        invalidateUserSessions(body.username);
      }
      return NextResponse.json({ success: true, disabled: result.disabled });
    }

    if (action === 'kickSession') {
      if (typeof body.sessionId !== 'string' || !body.sessionId) {
        return NextResponse.json({ error: '缺少会话 ID' }, { status: 400 });
      }
      return NextResponse.json({ success: true, kicked: AuthService.revokeSession(body.sessionId) });
    }

    const { username } = body;
    const result = resetUserPassword(username, admin.code);
    if ('error' in result) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }
    invalidateUserSessions(username);
    return NextResponse.json({ success: true, tempPassword: result.tempPassword });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : '操作失败';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

export async function DELETE(req: NextRequest) {
  const admin = verifyAdmin(req);
  if (!admin.valid) return admin.response;
  try {
    const { username } = await req.json();
    if (username === admin.code) {
      return NextResponse.json({ error: '不能删除自己' }, { status: 400 });
    }
    const ok = deleteUser(username, admin.code);
    if (!ok) return NextResponse.json({ error: '不能删除 admin 账号或用户不存在' }, { status: 400 });
    invalidateUserSessions(username);
    return NextResponse.json({ success: true });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : '删除失败';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
