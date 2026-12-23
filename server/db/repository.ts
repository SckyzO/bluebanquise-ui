import { reason } from '../oneLine';
import type { Database, Row, Value } from './database';

export type Repository = {
  /** The user's last "Mark as read", ms, or null. */
  lastVisit(user: string): Promise<number | null>;
  /** Rejects when the database does not answer. */
  check(): Promise<void>;
};

/** `log` gets one line when the database stops answering, and one when it answers again. */
export function createRepository(db: Database, log: (line: string) => void): Repository {
  let answers = true;

  async function query(sql: string, params?: Value[]): Promise<Row[]> {
    let rows: Row[];
    try {
      rows = await db.query(sql, params);
    } catch (error) {
      if (answers) log(`the database does not answer: ${reason(error)}`);
      answers = false;
      throw error;
    }
    if (!answers) log('the database answers again');
    answers = true;
    return rows;
  }

  return {
    async lastVisit(user) {
      const [row] = await query('SELECT last_visit FROM users WHERE name = $1', [user]);
      return (row?.last_visit ?? null) as number | null;
    },
    async check() {
      // A table of BBUI's: a server that came back without them would answer a bare SELECT 1.
      await query('SELECT version FROM schema_migrations LIMIT 1');
    },
  };
}
