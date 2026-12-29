import { randomUUID } from 'node:crypto';
import authSessions, { persistSessions, type AuthSession } from '@/lib/auth-sessions';
import { getUserByUsername } from '@/lib/user-db';
import { AUTH_CONSTANTS } from '@/lib/auth-constants';

export interface SessionValidationResult {
  valid: boolean;
  session?: AuthSession;
  shouldDelete?: boolean;
}

export class AuthService {
  static validateSession(token: string): SessionValidationResult {
    const session = authSessions.get(token);
    if (!session) {
      return { valid: false, shouldDelete: false };
    }

    const age = Date.now() - session.createdAt;
    if (age >= AUTH_CONSTANTS.SESSION_EXPIRY_MS) {
      return { valid: false, session, shouldDelete: true };
    }

    const user = getUserByUsername(session.code);
    if (!user || user.disabled) {
      return { valid: false, session, shouldDelete: true };
    }

    session.role = user.role;
    session.mustChangePassword = user.mustChangePassword;
    return { valid: true, session, shouldDelete: false };
  }

  static rotateLegacySession(token: string): { token: string; session: AuthSession } | null {
    const result = AuthService.validateSession(token);
    const legacy = result.session;
    if (!result.valid || !legacy || legacy.cookieAuth) {
      if (result.shouldDelete) AuthService.cleanupInvalidSession(token);
      return null;
    }

    const nextToken = AuthService.generateToken();
    const session: AuthSession = {
      id: legacy.id ?? randomUUID(),
      cookieAuth: true,
      createdAt: Date.now(),
      code: legacy.code,
      role: legacy.role,
      mustChangePassword: legacy.mustChangePassword,
    };
    authSessions.delete(token);
    authSessions.set(nextToken, session);
    try {
      persistSessions(true);
    } catch (error) {
      authSessions.delete(nextToken);
      authSessions.set(token, legacy);
      throw error;
    }
    return { token: nextToken, session };
  }

  static listActiveSessions() {
    const sessions: { id: string; code: string; role: AuthSession['role']; createdAt: number }[] = [];
    let migrated = false;
    for (const [token, session] of Array.from(authSessions)) {
      if (!AuthService.validateSession(token).valid) continue;
      if (!session.id) {
        session.id = randomUUID();
        migrated = true;
      }
      sessions.push({ id: session.id, code: session.code, role: session.role, createdAt: session.createdAt });
    }
    if (migrated) persistSessions(true);
    return sessions;
  }

  static revokeSession(id: string): boolean {
    for (const [token, session] of Array.from(authSessions)) {
      if (session.id !== id) continue;
      return AuthService.cleanupInvalidSession(token, true);
    }
    return false;
  }

  static cleanupInvalidSession(token: string, immediate = false): boolean {
    const session = authSessions.get(token);
    if (!session) return false;
    authSessions.delete(token);
    try {
      persistSessions(immediate);
    } catch (error) {
      authSessions.set(token, session);
      throw error;
    }
    return true;
  }

  static shouldRefreshSession(session: AuthSession): boolean {
    const age = Date.now() - session.createdAt;
    return age > AUTH_CONSTANTS.SESSION_REFRESH_THRESHOLD_MS;
  }

  static refreshSession(session: AuthSession): void {
    const previous = session.createdAt;
    session.createdAt = Date.now();
    try {
      persistSessions(true);
    } catch (error) {
      session.createdAt = previous;
      throw error;
    }
  }

  static cleanExpiredSessions(): void {
    const now = Date.now();
    authSessions.forEach((session, token) => {
      if (now - session.createdAt > AUTH_CONSTANTS.SESSION_EXPIRY_MS) {
        authSessions.delete(token);
      }
    });
  }

  static checkAndEvictOldestSession(userCode: string): { evicted: boolean; evictedToken?: string } {
    const userSessions: Array<{ token: string; createdAt: number }> = [];
    authSessions.forEach((session, token) => {
      if (session.code === userCode) userSessions.push({ token, createdAt: session.createdAt });
    });

    if (userSessions.length < AUTH_CONSTANTS.MAX_SESSIONS_PER_USER) return { evicted: false };

    userSessions.sort((a, b) => a.createdAt - b.createdAt);
    const oldest = userSessions[0];
    authSessions.delete(oldest.token);
    persistSessions();
    return { evicted: true, evictedToken: oldest.token };
  }

  static generateToken(): string {
    const bytes = new Uint8Array(AUTH_CONSTANTS.TOKEN_BYTE_LENGTH);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  }
}
