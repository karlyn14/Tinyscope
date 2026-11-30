import { createHash, randomBytes, randomUUID } from "node:crypto";

export interface ApiKeyRecord {
  id: string;
  name: string;
  /** First characters of the key, safe to show so people can tell keys apart. */
  prefix: string;
  createdAt: number;
  lastUsedAt: number | null;
  revoked: boolean;
}

interface Stored extends ApiKeyRecord {
  hash: string;
}

export const KEY_PREFIX = "tsk_";

// API keys are 256 random bits, so a fast hash (SHA-256) is enough: there is nothing to brute-force.
// (Passwords are different: humans pick them, so they get the deliberately slow scrypt.)
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

const toPublic = ({ hash: _hash, ...rest }: Stored): ApiKeyRecord => rest;

// TEMPORARY: keys live in memory and vanish on restart (M2 moves them into SQLite).
// Only the hash is stored. The plaintext key exists once, in the response to create().
export class ApiKeyStore {
  private byHash = new Map<string, Stored>();
  private byId = new Map<string, Stored>();

  constructor(private now: () => number = Date.now) {}

  create(name: string): { record: ApiKeyRecord; key: string } {
    const key = KEY_PREFIX + randomBytes(32).toString("base64url");
    return { record: this.add(name, key), key };
  }

  /** For development: lets a fixed key survive restarts while keys are in memory. */
  importKey(name: string, key: string): ApiKeyRecord {
    if (!key.startsWith(KEY_PREFIX) || key.length < KEY_PREFIX.length + 32) {
      throw new Error(`An API key must start with ${KEY_PREFIX} and be at least ${KEY_PREFIX.length + 32} characters.`);
    }
    return this.add(name, key);
  }

  private add(name: string, key: string): ApiKeyRecord {
    const hash = sha256(key);
    if (this.byHash.has(hash)) throw new Error("That API key already exists.");
    const stored: Stored = {
      id: randomUUID(),
      name,
      prefix: key.slice(0, 12),
      createdAt: this.now(),
      lastUsedAt: null,
      revoked: false,
      hash,
    };
    this.byHash.set(hash, stored);
    this.byId.set(stored.id, stored);
    return toPublic(stored);
  }

  /** Returns the key's record if it is valid and not revoked, otherwise null. */
  verify(key: string): ApiKeyRecord | null {
    if (!key.startsWith(KEY_PREFIX)) return null;
    const stored = this.byHash.get(sha256(key));
    if (!stored || stored.revoked) return null;
    stored.lastUsedAt = this.now();
    return toPublic(stored);
  }

  list(): ApiKeyRecord[] {
    return [...this.byId.values()].map(toPublic).sort((a, b) => b.createdAt - a.createdAt);
  }

  /** True if a key was revoked. Revoking twice is fine. */
  revoke(id: string): boolean {
    const stored = this.byId.get(id);
    if (!stored) return false;
    stored.revoked = true;
    return true;
  }
}
