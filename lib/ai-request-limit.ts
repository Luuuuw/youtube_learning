import { NextResponse } from 'next/server';

const INTERACTIVE = { requests: 60, windowMs: 10 * 60_000 };
const MAINTENANCE = { requests: 30, windowMs: 60 * 60_000 };
const POLICIES = { interactive: INTERACTIVE, maintenance: MAINTENANCE };
const USER_CONCURRENCY = 2;
const SERVER_CONCURRENCY = 8;
const BUSY_RETRY_SECONDS = 5;

type WorkKind = keyof typeof POLICIES;
type Usage = { active: number; requests: Record<WorkKind, number[]> };
type LimiterState = {
  accounts: Map<string, Usage>;
  active: number;
  maintenanceActive: boolean;
  nextCleanup: number;
};

const runtime = globalThis as typeof globalThis & { vibeAiLimiter?: LimiterState };
const state: LimiterState = runtime.vibeAiLimiter ??= {
  accounts: new Map(),
  active: 0,
  maintenanceActive: false,
  nextCleanup: 0,
};

type Admission =
  | { allowed: true; release: () => void }
  | { allowed: false; response: NextResponse };

function limited(code: 'AI_QUOTA_EXCEEDED' | 'AI_BUSY', error: string, retryAfter: number): Admission {
  return {
    allowed: false,
    response: NextResponse.json(
      { code, error },
      { status: 429, headers: { 'Retry-After': String(retryAfter), 'Cache-Control': 'no-store' } },
    ),
  };
}

function prune(usage: Usage, now: number) {
  usage.requests.interactive = usage.requests.interactive.filter(time => time > now - INTERACTIVE.windowMs);
  usage.requests.maintenance = usage.requests.maintenance.filter(time => time > now - MAINTENANCE.windowMs);
}

export function acquireAiWork(account: string, kind: WorkKind = 'interactive', units = 1): Admission {
  const now = Date.now();
  if (now >= state.nextCleanup) {
    state.nextCleanup = now + 60_000;
    state.accounts.forEach((usage, key) => {
      prune(usage, now);
      if (!usage.active && !usage.requests.interactive.length && !usage.requests.maintenance.length) {
        state.accounts.delete(key);
      }
    });
  }

  const usage: Usage = state.accounts.get(account) ?? { active: 0, requests: { interactive: [], maintenance: [] } };
  prune(usage, now);
  const requests = usage.requests[kind];
  const policy = POLICIES[kind];
  const overQuota = requests.length + units - policy.requests;
  if (overQuota > 0) {
    const expiresAt = (requests[overQuota - 1] ?? now) + policy.windowMs;
    const retryAfter = Math.max(1, Math.ceil((expiresAt - now) / 1000));
    return limited('AI_QUOTA_EXCEEDED', 'AI 使用次数已达上限，请稍后再试。', retryAfter);
  }

  if (usage.active >= USER_CONCURRENCY ||
      state.active >= SERVER_CONCURRENCY ||
      (kind === 'maintenance' && state.maintenanceActive)) {
    return limited('AI_BUSY', '还有 AI 任务正在处理，请稍后再试。', BUSY_RETRY_SECONDS);
  }

  for (let i = 0; i < units; i++) requests.push(now);
  state.accounts.set(account, usage);
  usage.active++;
  state.active++;
  if (kind === 'maintenance') state.maintenanceActive = true;

  let released = false;
  return {
    allowed: true,
    release() {
      if (released) return;
      released = true;
      usage.active--;
      state.active--;
      if (kind === 'maintenance') state.maintenanceActive = false;
    },
  };
}
