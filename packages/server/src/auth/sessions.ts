import { randomBytes } from "node:crypto";

// TEMPORARY: sessions live in memory, so a server restart signs everyone out.
// Server-side storage (not a self-contained token) means logout really revokes access.
export class SessionStore {
  private sessions = new Map<string, { userId: string; expiresAt: number }>();

  constructor(
    readonly ttlMs = 8 * 60 * 60 * 1000,
    private now: () => number = Date.now,
  ) {}

  create(userId: string): string {
    this.sweep();
    const id = randomBytes(32).toString("base64url"); // 256 bits: not guessable
    this.sessions.set(id, { userId, expiresAt: this.now() + this.ttlMs });
    return id;
  }

  /** Returns the user id for a live session, or null. */
  get(id: string): string | null {
    const s = this.sessions.get(id);
    if (!s) return null;
    if (s.expiresAt <= this.now()) {
      this.sessions.delete(id);
      return null;
    }
    return s.userId;
  }

  destroy(id: string): void {
    this.sessions.delete(id);
  }

  private sweep(): void {
    const t = this.now();
    for (const [id, s] of this.sessions) if (s.expiresAt <= t) this.sessions.delete(id);
  }
}
