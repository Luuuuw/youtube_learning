import { verifyAdmin } from '@/lib/auth-middleware';
import { NextRequest, NextResponse } from 'next/server';
import { computeAllVideoHealth } from '@/lib/video-health';

export async function GET(req: NextRequest) {
  const admin = verifyAdmin(req);
  if (!admin.valid) return admin.response;

  const { videos, summary } = computeAllVideoHealth();
  return NextResponse.json({ videos, summary });
}
