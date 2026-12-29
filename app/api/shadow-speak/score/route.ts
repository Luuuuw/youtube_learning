import { acquireAiWork } from '@/lib/ai-request-limit';
import { AI_MODELS } from '@/lib/ai-models';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, unauthorizedResponse } from '@/lib/auth-middleware';

const MINIMAX_API_URL = AI_MODELS.minimax_chat.endpoint;
const API_TIMEOUT_MS = 30_000;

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
  const auth = verifyAuth(req);
  if (!auth.valid || !auth.code) return unauthorizedResponse();

  let releaseAiWork: (() => void) | undefined;
  try {
    const { originalText, transcript, speakDuration, expectedDuration } = await req.json() as {
      originalText?: string;
      transcript?: string;
      speakDuration?: number;
      expectedDuration?: number;
    };

    if (typeof originalText !== 'string' || !originalText.trim() || originalText.length > 4000 ||
        typeof transcript !== 'string' || !transcript.trim() || transcript.length > 4000 ||
        (speakDuration !== undefined && !Number.isFinite(speakDuration)) ||
        (expectedDuration !== undefined && !Number.isFinite(expectedDuration))) {
      return NextResponse.json({ error: '缺少必要参数' }, { status: 400 });
    }

    const apiKey = process.env.MINIMAX_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: 'AI 服务未配置' }, { status: 500 });
    }

    const prompt = `Evaluate shadow speaking. Original: "${originalText}" User said: "${transcript}" Duration: ${speakDuration?.toFixed(1) || '?'}s / ${expectedDuration?.toFixed(1) || '?'}s. Score 0-100: accuracy(word correctness), fluency(rhythm/pacing), completeness(coverage). JSON only: {"accuracy":N,"fluency":N,"completeness":N,"tip":"one brief Chinese tip"}`;

    const admission = acquireAiWork(auth.code);
    if (!admission.allowed) return admission.response;
    releaseAiWork = admission.release;

    const content = await callMiniMax(
      [{ role: 'user', content: prompt }],
      apiKey,
    );

    let jsonStr = content.trim();
    const jsonMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (jsonMatch) jsonStr = jsonMatch[1].trim();

    let score;
    try {
      score = JSON.parse(jsonStr);
    } catch {
      const braceStart = jsonStr.indexOf('{');
      const braceEnd = jsonStr.lastIndexOf('}');
      if (braceStart >= 0 && braceEnd > braceStart) {
        score = JSON.parse(jsonStr.slice(braceStart, braceEnd + 1));
      } else {
        throw new Error('AI 返回格式无法解析');
      }
    }

    return NextResponse.json({ score });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : '评分失败';
    console.error('[shadow-speak/score]', msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  } finally {
    releaseAiWork?.();
  }
}
