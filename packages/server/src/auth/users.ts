import { randomUUID } from "node:crypto";
import { hashPassword, verifyPassword } from "./password.js";

export interface User {
  id: string;
  email: string;
  passwordHash: string;
}

export const MIN_PASSWORD_LENGTH = 10;

// TEMPORARY: users live in memory and vanish on restart.
// M2 moves them into SQLite, with a first-run CLI to create the admin account.
export class UserStore {
  private byEmail = new Map<string, User>();
  private byId = new Map<string, User>();
  // Hashed once so we can burn the same time when an email doesn't exist.
  private dummyHash = hashPassword("timing-equaliser-not-a-real-password");

  async create(email: string, password: string): Promise<User> {
    if (password.length < MIN_PASSWORD_LENGTH) {
      throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
    }
    const key = email.toLowerCase();
    if (this.byEmail.has(key)) throw new Error("That email already has an account.");
    const user: User = { id: randomUUID(), email: key, passwordHash: await hashPassword(password) };
    this.byEmail.set(key, user);
    this.byId.set(user.id, user);
    return user;
  }

  findById(id: string): User | undefined {
    return this.byId.get(id);
  }

  /** Returns the user, or null. Takes about the same time whether or not the email exists. */
  async verify(email: string, password: string): Promise<User | null> {
    const user = this.byEmail.get(email.toLowerCase());
    if (!user) {
      await verifyPassword(password, await this.dummyHash);
      return null;
    }
    return (await verifyPassword(password, user.passwordHash)) ? user : null;
  }
}
