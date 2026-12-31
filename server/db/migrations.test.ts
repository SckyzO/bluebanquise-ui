import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  POSTGRES_MIGRATIONS,
  readMigrations,
  SQLITE_MIGRATIONS,
  type Migration,
} from './migrations';

const file = (name: string) => `./migrations/${name}.sqlite.sql`;

/**
 * The SHA-256 of each file, as it was merged. A site may have run it, so it never changes again: a
 * change is a new pair of files, with its line here.
 */
const MERGED: Record<string, { sqlite: string; pg: string }> = {
  '0001_users': {
    sqlite: '20e7ee680d6f12279e4e52a7f616755446c35ddc1e79c3078b7853587c918823',
    pg: 'baf82f6f4ad74e39db3067ed0d6b3df0f91921e8c5c2d378ffc09b106d6dc5d4',
  },
  '0002_store': {
    sqlite: '61693afbb01b4fde2a6572fdbf6140f6f3bf13fee0a1112852c902c9072cb80a',
    pg: '2f27934d2797745eb0325157962f65c13b89fcb16b2d196c125e4704bd1388da',
  },
  '0003_redaction': {
    sqlite: '4c8b3e828bb3bd6dba37ec4f7eee336d2bdf4f9e4f8c425119d2342c34421732',
    pg: '5f5b6c06125706965fe6f2a4e560bc5dd808446b12951d0a974e91863d0ef48f',
  },
  '0004_worker': {
    sqlite: '6e395909a8bbcc9ba71ea33a8d0e9ce23383358b784f181839983ea72ef048a3',
    pg: '5a77fc7c77842a0bfb59059fe104d8ed9dde153b3d331aff5309a2231361a54d',
  },
  '0005_plans': {
    sqlite: '874820d111b30cc2ba1cedfea77e5f47be2bc6a1cfe7eea91688928ce92913ef',
    pg: '37929cea5b266672ffe9d8d4ab0d1ba945f82bf51fa81a22f0883b34abdb77ad',
  },
};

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

  it('never change once merged', () => {
    const sums = (migrations: Migration[]) =>
      migrations.map(({ sql }) => createHash('sha256').update(sql).digest('hex'));
    const names = SQLITE_MIGRATIONS.map(
      ({ version, name }) => `${String(version).padStart(4, '0')}_${name}`
    );
    expect(names).toEqual(Object.keys(MERGED));
    expect(sums(SQLITE_MIGRATIONS)).toEqual(Object.values(MERGED).map(({ sqlite }) => sqlite));
    expect(sums(POSTGRES_MIGRATIONS)).toEqual(Object.values(MERGED).map(({ pg }) => pg));
  });
});
