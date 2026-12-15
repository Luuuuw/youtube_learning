import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { verifyAuth, unauthorizedResponse, forbiddenResponse } from '@/lib/auth-middleware';
import { atomicWriteJsonSync } from '@/lib/atomic-write';
import { invalidateVideoCache } from '@/lib/videos';

const CONTENT_DIR = path.join(process.cwd(), 'public', 'content');
const VALID_VIDEO_ID = /^[a-zA-Z0-9_-]+$/;
const MAX_OFFSET_S = 5;

export async function POST(req: NextRequest) {
  const auth = verifyAuth(req);
  if (!auth.valid) return unauthorizedResponse();
  if (auth.role !== 'admin') return forbiddenResponse('需要管理员权限');

  try {
    const body = await req.json();
    const { videoId, offsetS } = body as { videoId?: unknown; offsetS?: unknown };

    if (typeof videoId !== 'string' || !VALID_VIDEO_ID.test(videoId)) {
      return NextResponse.json({ error: '无效的视频ID' }, { status: 400 });
    }
    if (typeof offsetS !== 'number' || !isFinite(offsetS) || Math.abs(offsetS) > MAX_OFFSET_S) {
      return NextResponse.json(
        { error: `offsetS 必须是 ±${MAX_OFFSET_S} 秒内的数字` },
        { status: 400 }
      );
    }

    const metaPath = path.join(CONTENT_DIR, videoId, 'meta.json');
    if (!fs.existsSync(metaPath)) {
      return NextResponse.json({ error: '视频不存在（缺少 meta.json）' }, { status: 404 });
    }

    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
    // 规整到毫秒级，避免浮点噪声
    const rounded = Math.round(offsetS * 1000) / 1000;
    if (rounded === 0) {
      delete meta.subtitleOffset;
    } else {
      meta.subtitleOffset = rounded;
    }
    atomicWriteJsonSync(metaPath, meta);
    invalidateVideoCache(videoId);

    return NextResponse.json({ ok: true, videoId, subtitleOffset: rounded });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : '未知错误';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
