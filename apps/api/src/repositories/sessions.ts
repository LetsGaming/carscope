import { getRow, type Db, type SqlRow } from "../db/index.ts";

export class SessionRepository {
  readonly #db: Db;

  constructor(db: Db) {
    this.#db = db;
  }

  insert(tokenHash: string, expiresAt: string): void {
    this.#db.prepare("INSERT INTO sessions (token_hash, created_at, expires_at) VALUES (?,?,?)")
      .run(tokenHash, new Date().toISOString(), expiresAt);
  }

  isLive(tokenHash: string, now: string): boolean {
    return getRow<SqlRow>(
      this.#db.prepare("SELECT 1 FROM sessions WHERE token_hash = ? AND expires_at > ?"),
      tokenHash, now,
    ) !== undefined;
  }

  remove(tokenHash: string): void {
    this.#db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
  }

  removeExpired(now: string): void {
    this.#db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(now);
  }
}
