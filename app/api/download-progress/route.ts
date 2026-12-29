import { verifyAdmin } from '@/lib/auth-middleware';
import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';

const PROGRESS_FILE = path.join(process.cwd(), 'download-progress.json');

export interface VideoProgressItem {
  url: string;
  title?: string;
  status: 'queued' | 'downloading' | 'done' | 'failed' | 'skipped';
  pct: number;
  error?: string;
}

export interface DownloadProgress {
  status: 'idle' | 'running' | 'completed' | 'error';
  total: number;
  completed: number;
  failed: number;
  currentUrl: string;
  currentTitle: string;
  logs: string[];
  perVideo?: Record<string, VideoProgressItem>;
  updatedAt: string;
}

function getProgress(): DownloadProgress {
  if (!fs.existsSync(PROGRESS_FILE)) {
    return {
      status: 'idle',
      total: 0,
      completed: 0,
      failed: 0,
      currentUrl: '',
      currentTitle: '',
      logs: [],
      updatedAt: new Date().toISOString(),
    };
  }
  try {
    const raw = fs.readFileSync(PROGRESS_FILE, 'utf-8');
    return JSON.parse(raw);
  } catch {
    return {
      status: 'idle',
      total: 0,
      completed: 0,
      failed: 0,
      currentUrl: '',
      currentTitle: '',
      logs: [],
      updatedAt: new Date().toISOString(),
    };
  }
}

function setProgress(progress: DownloadProgress) {
  try {
    fs.writeFileSync(PROGRESS_FILE, JSON.stringify(progress, null, 2), 'utf-8');
  } catch {
    // 写入失败静默处理
  }
}

export async function GET(req: NextRequest) {
  const admin = verifyAdmin(req);
  if (!admin.valid) return admin.response;
  try {
    return NextResponse.json(getProgress());
  } catch (e: any) {
    return NextResponse.json({ error: e.message || '获取进度失败' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const admin = verifyAdmin(req);
  if (!admin.valid) return admin.response;

  try {
    const body = await req.json();
    setProgress(body);
    return NextResponse.json({ success: true });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || '更新进度失败' }, { status: 500 });
  }
}
