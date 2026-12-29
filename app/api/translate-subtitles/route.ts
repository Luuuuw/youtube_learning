import { acquireAiWork } from '@/lib/ai-request-limit';
import { NextRequest, NextResponse } from 'next/server';
import { translateSubtitlesForVideo } from '@/lib/translate';
import { parseVtt } from '@/lib/vtt-parser';
import fs from 'fs';
import path from 'path';
import { verifyAuth, verifyAdmin, unauthorizedResponse } from '@/lib/auth-middleware';
import { getVideoById } from '@/lib/videos';
const CONTENT_DIR = path.join(process.cwd(), 'public', 'content');
const VALID_VIDEO_ID = /^[a-zA-Z0-9_-]+$/;

export async function POST(req: NextRequest) {
  const admin = verifyAdmin(req);
  if (!admin.valid) return admin.response;

  let releaseAiWork: (() => void) | undefined;
  try {
    const { videoId } = await req.json() as { videoId?: unknown };
    if (typeof videoId !== 'string' || !VALID_VIDEO_ID.test(videoId)) {
      return NextResponse.json({ error: '无效的 videoId' }, { status: 400 });
    }

    const video = getVideoById(videoId);
    if (!video) return NextResponse.json({ error: '视频不存在' }, { status: 404 });
    if (video.subtitles.length === 0) {
      return NextResponse.json({ error: '该视频没有可用的英文字幕' }, { status: 400 });
    }

    const cached = video.zhSubtitles;
    const translatedCount = cached.filter(subtitle => subtitle.text.trim()).length;
    if (!video.zhNeedsRetranslate && translatedCount > 0 && translatedCount >= cached.length / 2) {
      return NextResponse.json({ message: '中文字幕已存在', cached: true, zhSubtitles: cached });
    }

    const admission = acquireAiWork(admin.code, 'maintenance');
    if (!admission.allowed) return admission.response;
    releaseAiWork = admission.release;

    const zhSubtitles = await translateSubtitlesForVideo(videoId, video.subtitles, { replaceInvalidCache: true });
    if (zhSubtitles.length === 0) {
      return NextResponse.json({ error: '翻译失败' }, { status: 500 });
    }
    return NextResponse.json({
      message: '翻译完成',
      translated: zhSubtitles.length,
      total: video.subtitles.length,
      zhSubtitles,
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : '未知错误';
    return NextResponse.json({ error: msg }, { status: 500 });
  } finally {
    releaseAiWork?.();
  }
}

// 客户端轮询用：检查某个视频的中文字幕是否已就绪
export async function GET(req: NextRequest) {
  if (!verifyAuth(req).valid) return unauthorizedResponse();
  const { searchParams } = new URL(req.url);
  const videoId = searchParams.get('videoId');
  if (!videoId || !VALID_VIDEO_ID.test(videoId)) {
    return NextResponse.json({ error: '无效的 videoId' }, { status: 400 });
  }
  const zhVttPath = path.join(CONTENT_DIR, videoId, 'video.zh-Hans.vtt');
  const zhJsonPath = path.join(CONTENT_DIR, videoId, 'video.zh-Hans.json');
  const exists = fs.existsSync(zhVttPath) || fs.existsSync(zhJsonPath);
  let hasContent = false;
  if (fs.existsSync(zhJsonPath)) {
    try {
      const map = JSON.parse(fs.readFileSync(zhJsonPath, 'utf-8'));
      const vals = Object.values(map) as string[];
      hasContent = vals.filter(v => v && v.trim()).length > vals.length * 0.3;
    } catch {}
  } else if (fs.existsSync(zhVttPath)) {
    try {
      const subs = parseVtt(fs.readFileSync(zhVttPath, 'utf-8'));
      hasContent = subs.some(s => s.text && s.text.trim());
    } catch {}
  }
  return NextResponse.json({ done: exists && hasContent });
}
