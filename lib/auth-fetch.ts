const legacyKey = 've-session-token';
const legacyKeys = [legacyKey, 've-session-role', 've-session-code', 've-display-name', 've-must-change-password'];

function readLegacyToken() {
  try {
    return localStorage.getItem(legacyKey);
  } catch {
    return null;
  }
}

function hasLegacySession() {
  return !!readLegacyToken() || document.cookie.split(';').some(cookie => cookie.trimStart().startsWith(legacyKey + '='));
}

export function clearLegacyBrowserSession() {
  try {
    for (const key of legacyKeys) localStorage.removeItem(key);
  } catch {
    // Cookie sessions still work if browser storage is unavailable.
  }
}

export async function withBrowserSessionLock<T>(action: () => Promise<T>): Promise<T> {
  return navigator.locks ? await navigator.locks.request('vibe-session', action) : action();
}

let pending: Promise<Response> | undefined;

export function verifyBrowserSession(): Promise<Response> {
  if (pending) return pending;

  const verify = async () => {
    const legacy = readLegacyToken();
    const response = await fetch('/api/auth/verify', {
      method: 'POST',
      credentials: 'same-origin',
      ...(legacy ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ legacyToken: legacy }) } : {}),
    });
    if (response.ok || response.status === 401) clearLegacyBrowserSession();
    return response;
  };

  pending = withBrowserSessionLock(verify).finally(() => { pending = undefined; });
  return pending;
}

export async function authFetch(url: string, options: RequestInit = {}): Promise<Response> {
  if (typeof window !== 'undefined' && (pending || hasLegacySession())) {
    await verifyBrowserSession().catch(() => undefined);
  }
  const response = await fetch(url, { ...options, credentials: 'same-origin' });
  if (response.status === 401 && typeof window !== 'undefined') {
    window.dispatchEvent(new Event('ve-unauthorized'));
  }
  return response;
}
