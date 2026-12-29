import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { getVideoById } from '@/lib/videos';
import { revalidatePath } from 'next/cache';
import { verifyAdmin, verifyAuth, unauthorizedResponse } from '@/lib/auth-middleware';

const CONTENT_DIR = path.join(process.cwd(), 'public', 'content');
const VALID_VIDEO_ID = /^[a-zA-Z0-9_-]+$/;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = verifyAuth(request);
  if (!auth.valid) return unauthorizedResponse();
  try {
    const { id } = await params;
    const video = getVideoById(id);
    if (!video) {
      return NextResponse.json({ error: 'Video not found' }, { status: 404 });
    }
    return NextResponse.json(video);
  } catch (e: any) {
    return NextResponse.json({ error: e.message || '获取视频失败' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const admin = verifyAdmin(request);
  if (!admin.valid) return admin.response;

  const { id } = await params;

  if (!VALID_VIDEO_ID.test(id)) {
    return NextResponse.json({ error: '无效的视频ID' }, { status: 400 });
  }

  const videoDir = path.join(CONTENT_DIR, id);
  if (!fs.existsSync(videoDir)) {
    return NextResponse.json({ error: '视频不存在' }, { status: 404 });
  }

  try {
    fs.rmSync(videoDir, { recursive: true, force: true });
    revalidatePath('/');
    revalidatePath(`/${id}`);
    return NextResponse.json({ success: true, id });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : '删除失败';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
