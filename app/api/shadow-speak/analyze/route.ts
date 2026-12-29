import { acquireAiWork } from '@/lib/ai-request-limit';
import { AI_MODELS } from '@/lib/ai-models';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAdmin } from '@/lib/auth-middleware';
import { atomicWriteJsonSync } from '@/lib/atomic-write';
import { getVideoById } from '@/lib/videos';
import fs from 'fs';
import path from 'path';

const MINIMAX_API_URL = AI_MODELS.minimax_chat.endpoint;
const API_TIMEOUT_MS = 60_000;
const CONTENT_DIR = path.join(process.cwd(), 'public', 'content');
const VALID_VIDEO_ID = /^[a-zA-Z0-9_-]+$/;

async function callMiniMax(messages: { role: string; content: string }[], apiKey: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), API_TIMEOUT_MS);
  try {
    const res = await fetch(MINIMAX_API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ model: AI_MODELS.minimax_chat.id, messages }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`API ${res.status}`);
    const data = await res.json();
    return data.choices?.[0]?.message?.content || '';
  } finally {
    clearTimeout(timer);
  }
}

export async function POST(req: NextRequest) {
  const admin = verifyAdmin(req);
  if (!admin.valid) return admin.response;

  let releaseAiWork: (() => void) | undefined;
  try {
    const { videoId, subtitle: cue } = await req.json() as {
      videoId?: unknown;
      subtitle?: { startTime?: number; endTime?: number };
    };
    if (typeof videoId !== 'string' || !VALID_VIDEO_ID.test(videoId)) {
      return NextResponse.json({ error: '无效的视频ID' }, { status: 400 });
    }
    if (!cue || typeof cue.startTime !== 'number' || typeof cue.endTime !== 'number' ||
        !Number.isFinite(cue.startTime) || !Number.isFinite(cue.endTime)) {
      return NextResponse.json({ error: '缺少有效的字幕时间' }, { status: 400 });
    }
    const video = getVideoById(videoId);
    if (!video) return NextResponse.json({ error: '视频不存在' }, { status: 404 });
    const cueStart = cue.startTime;
    const cueEnd = cue.endTime;
    const subtitle = video.subtitles.find(item =>
      Math.abs(item.startTime - cueStart) < 0.01 && Math.abs(item.endTime - cueEnd) < 0.01);
    if (!subtitle || !subtitle.text.trim()) {
      return NextResponse.json({ error: '未找到对应的原始字幕' }, { status: 404 });
    }

    const cachePath = path.join(CONTENT_DIR, videoId, 'shadow-tips.json');
    const readTips = (): Record<string, unknown> => {
      try {
        return JSON.parse(fs.readFileSync(cachePath, 'utf-8')) ?? {};
      } catch {
        return {};
      }
    };

    const cacheKey = `${subtitle.startTime.toFixed(2)}-${subtitle.endTime.toFixed(2)}`;
    const cached = readTips()[cacheKey];
    if (cached) return NextResponse.json({ analysis: cached, fromCache: true });

    const apiKey = process.env.MINIMAX_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: 'AI 服务未配置' }, { status: 500 });
    }

    const duration = subtitle.endTime - subtitle.startTime;
    const wordCount = subtitle.text.split(/\s+/).filter(Boolean).length;
    const wpm = duration > 0 ? Math.round((wordCount / duration) * 60) : 0;

    const systemPrompt = `# 英语跟读分析系统

## 身份
你是一位专业的英语语音教练，擅长分析英语句子的发音难点和跟读技巧。

## 任务
分析给定的英语句子，提供跟读指导。需要从以下维度分析：

### 输出格式（严格JSON，不要markdown标记）
{
  "level": "beginner" | "intermediate" | "advanced",
  "levelLabel": "入门" | "中级" | "进阶",
  "speed": {
    "wpm": 数字,
    "label": "慢速" | "正常" | "较快" | "快速",
    "tip": "速度相关建议"
  },
  "connectedSpeech": [
    {
      "words": "连读的词组",
      "type": "连读" | "同化" | "省音",
      "description": "中文说明如何连读"
    }
  ],
  "stress": [
    {
      "word": "需要重读的词",
      "reason": "为什么重读"
    }
  ],
  "swallowed": [
    {
      "word": "吞音的词/音",
      "description": "中文说明吞音规则"
    }
  ],
  "tips": [
    "跟读技巧1",
    "跟读技巧2",
    "跟读技巧3"
  ]
}

### 分析规则
1. **level**: 根据句子复杂度、语速、发音难度综合判断
   - beginner: 简单句、慢速、常见词汇
   - intermediate: 中等复杂度、正常语速、有连读
   - advanced: 复杂句、快速、多处连读/吞音/弱读
2. **speed**: 根据提供的 WPM 判断
   - < 120: 慢速
   - 120-160: 正常
   - 160-200: 较快
   - > 200: 快速
3. **connectedSpeech**: 找出句子中可能出现的连读、同化、省音现象
4. **stress**: 标出句子中需要重读的关键词（实词、信息词）
5. **swallowed**: 标出可能吞音/弱读的地方
6. **tips**: 给出3-5条实用的跟读建议，包括节奏、语调、呼吸等`;

    const userPrompt = `请分析以下英语句子的跟读要点：

句子："${subtitle.text}"
时长：${duration.toFixed(1)} 秒
语速：约 ${wpm} WPM（每分钟词数）

请提供完整的跟读分析。`;

    const admission = acquireAiWork(admin.code, 'maintenance');
    if (!admission.allowed) return admission.response;
    releaseAiWork = admission.release;

    const content = await callMiniMax(
      [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      apiKey
    );

    let jsonStr = content.trim();
    const jsonMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (jsonMatch) {
      jsonStr = jsonMatch[1].trim();
    }

    let analysis;
    try {
      analysis = JSON.parse(jsonStr);
    } catch {
      const braceStart = jsonStr.indexOf('{');
      const braceEnd = jsonStr.lastIndexOf('}');
      if (braceStart >= 0 && braceEnd > braceStart) {
        analysis = JSON.parse(jsonStr.slice(braceStart, braceEnd + 1));
      } else {
        throw new Error('AI 返回格式无法解析');
      }
    }

    atomicWriteJsonSync(cachePath, { ...readTips(), [cacheKey]: analysis });

    return NextResponse.json({ analysis, fromCache: false });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : '分析失败';
    console.error('[shadow-speak/analyze]', msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  } finally {
    releaseAiWork?.();
  }
}
