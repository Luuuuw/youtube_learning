import { verifyAdmin } from '@/lib/auth-middleware';
import { NextRequest, NextResponse } from 'next/server';
import { computeUserAnalytics, computeUserDetail } from '@/lib/user-analytics';

export async function GET(req: NextRequest) {
  const admin = verifyAdmin(req);
  if (!admin.valid) return admin.response;

  const url = new URL(req.url);
  const user = url.searchParams.get('user');
  if (user) {
    const detail = computeUserDetail(user);
    if (!detail) return NextResponse.json({ error: '用户不存在' }, { status: 404 });
    return NextResponse.json(detail);
  }

  return NextResponse.json(computeUserAnalytics());
}
