import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { D1Database } from '@cloudflare/workers-types';

/**
 * Adaptador mínimo com a mesma interface do D1 que o Worker usa
 * (prepare/bind/first/all/run e batch transacional), em cima do SQLite do Node.
 * Permite testar as rotas e o SQL de verdade, com as migrations reais.
 */
class Stmt {
  constructor(
    private db: DatabaseSync,
    private sql: string,
    private params: unknown[] = [],
  ) {}
  bind(...params: unknown[]) {
    return new Stmt(this.db, this.sql, params);
  }
  private p() {
    return this.params as (string | number | null)[];
  }
  async first<T>() {
    return (this.db.prepare(this.sql).get(...this.p()) as T) ?? null;
  }
  async all<T>() {
    return { results: this.db.prepare(this.sql).all(...this.p()) as T[], success: true };
  }
  async run() {
    const r = this.runSync();
    return { success: true, meta: { changes: Number(r.changes) } };
  }
  runSync() {
    return this.db.prepare(this.sql).run(...this.p());
  }
}

export function createTestDb(): { db: D1Database; raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  const dir = join(import.meta.dirname, '..', 'migrations');
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) raw.exec(readFileSync(join(dir, f), 'utf8'));
  const db = {
    prepare: (sql: string) => new Stmt(raw, sql),
    async batch(stmts: Stmt[]) {
      raw.exec('BEGIN');
      try {
        for (const s of stmts) s.runSync();
        raw.exec('COMMIT');
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      }
      return stmts.map(() => ({ success: true }));
    },
  };
  return { db: db as unknown as D1Database, raw };
}
