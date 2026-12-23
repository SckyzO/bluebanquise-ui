import { describe, expect, it } from 'vitest';
import {
  POSTGRES_MIGRATIONS,
  readMigrations,
  SQLITE_MIGRATIONS,
  type Migration,
} from './migrations';

const file = (name: string) => `./migrations/${name}.sqlite.sql`;

describe('readMigrations', () => {
  it('sorts the files by number', () => {
    const files = { [file('0002_two')]: 'second', [file('0001_one')]: 'first' };
    expect(readMigrations(files)).toEqual([
      { version: 1, name: 'one', sql: 'first' },
      { version: 2, name: 'two', sql: 'second' },
    ]);
  });

  it('refuses a gap', () => {
    const files = { [file('0001_one')]: '', [file('0003_three')]: '' };
    expect(() => readMigrations(files)).toThrow('expected migration 0002, got 0003_three');
  });

  it('refuses two files with one number', () => {
    const files = { [file('0001_one')]: '', [file('0001_other')]: '' };
    expect(() => readMigrations(files)).toThrow('expected migration 0002, got 0001_other');
  });

  it.each(['1_one.sqlite.sql', '0001.sqlite.sql', '0001_one.sql', '0001_one.sqlite.sql.bak'])(
    'refuses the name %s',
    (name) => {
      const path = `./migrations/${name}`;
      expect(() => readMigrations({ [path]: '' })).toThrow(
        `${path} is not named NNNN_name.<engine>.sql`
      );
    }
  );
});

describe('the migrations of the two engines', () => {
  it('have the same versions and names', () => {
    const names = (migrations: Migration[]) =>
      migrations.map(({ version, name }) => [version, name]);
    expect(names(POSTGRES_MIGRATIONS)).toEqual(names(SQLITE_MIGRATIONS));
  });

  it.each([
    ['SQLite', SQLITE_MIGRATIONS],
    ['PostgreSQL', POSTGRES_MIGRATIONS],
  ])('leave the transaction and the settings to the engine: %s', (_, migrations) => {
    expect(migrations).not.toEqual([]);
    for (const { sql } of migrations) {
      expect(sql).not.toMatch(/\b(BEGIN|COMMIT|ROLLBACK|PRAGMA)\b/i);
    }
  });
});
