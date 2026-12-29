import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as score } from '@/app/api/shadow-speak/score/route';
import { POST as lookup } from '@/app/api/lookup/route';
import { acquireAiWork } from '@/lib/ai-request-limit';

vi.mock('@/lib/auth-middleware', () => ({
  verifyAuth: (request: NextRequest) => {
    const code = request.cookies.get('test-account')?.value;
    return code ? { valid: true, code } : { valid: false };
  },
  unauthorizedResponse: () => new Response(null, { status: 401 }),
}));

vi.mock('@/lib/local-dict', () => ({
  getLocalDictEntry: (word: string) => word === 'hello' ? { word, definition: '你好' } : null,
}));

function request(path: string, account: string, body: object) {
  return new NextRequest('http://localhost' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: 'test-account=' + account },
    body: JSON.stringify(body),
  });
}

function scoreRequest(account: string) {
  return request('/api/shadow-speak/score', account, { originalText: 'Hello.', transcript: 'Hello.' });
}

function lookupRequest(account: string, word: string) {
  return request('/api/lookup', account, { word, context: 'Hello.', promptType: 'dictionary' });
}

function providerResponse() {
  return Response.json({ choices: [{ message: { content: '{"accuracy":100,"fluency":100,"completeness":100,"tip":"很好"}' } }] });
}

describe('AI request limits', () => {
  const provider = vi.fn<typeof fetch>();

  beforeEach(() => {
    provider.mockReset();
    vi.stubEnv('MINIMAX_API_KEY', 'test-provider-key');
    vi.stubGlobal('fetch', provider);
    provider.mockImplementation(async () => providerResponse());
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('shares the active limit across routes while cached and other accounts can proceed', async () => {
    const complete: ((response: Response) => void)[] = [];
    provider.mockImplementation(() => new Promise(resolve => complete.push(resolve)));

    const jobs = [score(scoreRequest('busy-account')), score(scoreRequest('busy-account'))];
    try {
      await vi.waitFor(() => expect(complete).toHaveLength(2));
      const blocked = await lookup(lookupRequest('busy-account', 'noncachedword'));
      expect(blocked.status).toBe(429);
      expect(blocked.headers.get('Retry-After')).toBe('5');
      expect(await blocked.json()).toMatchObject({ code: 'AI_BUSY' });
      expect(provider).toHaveBeenCalledTimes(2);
      expect((await lookup(lookupRequest('busy-account', 'hello'))).status).toBe(200);

      jobs.push(score(scoreRequest('other-account')));
      await vi.waitFor(() => expect(complete).toHaveLength(3));
    } finally {
      for (const finish of complete) finish(providerResponse());
      await Promise.all(jobs);
    }

    provider.mockImplementation(async () => providerResponse());
    expect((await score(scoreRequest('busy-account'))).status).toBe(200);
  });

  it('rejects over quota before contacting the model and restores quota as the window expires', async () => {
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    for (let i = 0; i < 60; i++) {
      expect((await score(scoreRequest('quota-account'))).status).toBe(200);
    }
    const blocked = await score(scoreRequest('quota-account'));
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toMatchObject({ code: 'AI_QUOTA_EXCEEDED' });
    expect(blocked.headers.get('Retry-After')).toBe('600');
    expect(provider).toHaveBeenCalledTimes(60);

    clock.mockReturnValue(now + 600_000);
    expect((await score(scoreRequest('quota-account'))).status).toBe(200);
    expect(provider).toHaveBeenCalledTimes(61);
  });

  it('allows later requests after upstream errors and never admits invalid input', async () => {
    const invalid = request('/api/shadow-speak/score', 'failed-upstream', {
      originalText: 'Hello.',
      transcript: 'x'.repeat(4001),
    });
    expect((await score(invalid)).status).toBe(400);
    expect(provider).not.toHaveBeenCalled();

    provider.mockRejectedValueOnce(new Error('provider unavailable'))
      .mockRejectedValueOnce(new Error('provider unavailable'));
    const rejected = await Promise.all([score(scoreRequest('failed-upstream')), score(scoreRequest('failed-upstream'))]);
    expect(rejected.map(response => response.status)).toEqual([500, 500]);
    expect((await score(scoreRequest('failed-upstream'))).status).toBe(200);
  });

  it('reserves all units of a batch before it can run', async () => {
    const batch = acquireAiWork('weighted-account', 'interactive', 54);
    if (!batch.allowed) throw new Error('Failed to reserve batch quota');
    batch.release();
    const rejected = acquireAiWork('weighted-account', 'interactive', 7);
    if (rejected.allowed) {
      rejected.release();
      throw new Error('Accepted a batch that exceeded the quota');
    }
    expect(await rejected.response.json()).toMatchObject({ code: 'AI_QUOTA_EXCEEDED' });
    const remainder = acquireAiWork('weighted-account', 'interactive', 6);
    expect(remainder.allowed).toBe(true);
    if (remainder.allowed) remainder.release();
  });

  it('limits site-wide concurrency and serializes maintenance without blocking interactive work', async () => {
    const batch = acquireAiWork('maintenance-account', 'maintenance');
    if (!batch.allowed) throw new Error('Failed to start maintenance test');
    const work = [batch];
    try {
      const duplicate = acquireAiWork('other-admin', 'maintenance');
      expect(duplicate.allowed).toBe(false);
      for (let i = 0; i < 7; i++) {
        const job = acquireAiWork('slot-' + i);
        if (!job.allowed) throw new Error('Failed to start interactive work');
        work.push(job);
      }
      const full = acquireAiWork('extra-account');
      if (full.allowed) {
        full.release();
        throw new Error('Accepted a ninth concurrent request');
      }
      expect(full.response.status).toBe(429);
    } finally {
      for (const job of work) job.release();
    }
    const next = acquireAiWork('other-admin', 'maintenance');
    expect(next.allowed).toBe(true);
    if (next.allowed) next.release();
  });
});
