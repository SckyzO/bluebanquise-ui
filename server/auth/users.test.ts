import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createUsersReader, createUsersSource } from './users';

const FIXTURE = join(__dirname, 'fixtures', 'users');
const dirs: string[] = [];

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function tmp(files: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'bbui-users-'));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(dir, name, '..'), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

function read(dir: string) {
  const log: string[] = [];
  const reader = createUsersReader(dir, (line) => log.push(line));
  return { reader, log, users: reader() };
}

const entry = (name: string, role = 'viewer') =>
  `users:\n  ${name}:\n    password_hash: h-${name}\n    role: ${role}\n`;
const needs = (path: string, name: string) =>
  `WebUI users file ${path}: user ${name} needs a password_hash and a role (viewer, operator, admin), ignored`;

describe('createUsersReader', () => {
  it('reads the file the roles render', () => {
    const { users, log } = read(FIXTURE);
    expect([...users.keys()]).toEqual(['alice', 'jdoe', 'akim']);
    expect(users.get('alice')?.role).toBe('admin');
    expect(users.get('jdoe')?.role).toBe('operator');
    expect(users.get('akim')?.role).toBe('viewer');
    expect(users.get('alice')?.passwordHash).toMatch(/^pbkdf2:sha256:1000\$/);
    expect(log).toEqual([]);
  });

  it('reads the block style', () => {
    const { users } = read(tmp({ 'users.yml': entry('bob') }));
    expect(users.get('bob')).toEqual({ passwordHash: 'h-bob', role: 'viewer' });
  });

  it('lets the first file define a name', () => {
    const both = (name: string, role: string) =>
      `  ${name}:\n    password_hash: h-${name}\n    role: ${role}\n`;
    const dir = tmp({
      'users.yml': `users:\n${both('dave', 'admin')}`,
      'users.d/a.yml': `users:\n${both('dave', 'viewer')}${both('carol', 'admin')}`,
      'users.d/b.yml': `users:\n${both('carol', 'viewer')}`,
    });
    const { users, log } = read(dir);
    expect(users.get('dave')?.role).toBe('admin');
    expect(users.get('carol')?.role).toBe('admin');
    expect(log).toEqual([
      `WebUI users file ${join(dir, 'users.d/a.yml')}: user dave already defined, ignored`,
      `WebUI users file ${join(dir, 'users.d/b.yml')}: user carol already defined, ignored`,
    ]);
  });

  it('gives an invalid entry no name', () => {
    const dir = tmp({
      'users.yml': 'users:\n  jdoe:\n    password_hash: x\n',
      'users.d/a.yml': entry('jdoe', 'operator'),
    });
    const { users, log } = read(dir);
    expect(users.get('jdoe')).toEqual({ passwordHash: 'h-jdoe', role: 'operator' });
    expect(log).toEqual([needs(join(dir, 'users.yml'), 'jdoe')]);
  });

  it('keeps the name logout for the Log out button of the packs, in any file', () => {
    const dir = tmp({
      'users.yml': `${entry('logout', 'admin')}  bob:\n    password_hash: h\n    role: viewer\n`,
      'users.d/a.yml': entry('logout'),
    });
    const { users, log } = read(dir);
    expect([...users.keys()]).toEqual(['bob']);
    expect(log).toEqual(
      ['users.yml', 'users.d/a.yml'].map(
        (name) => `WebUI users file ${join(dir, name)}: user name logout is reserved, ignored`
      )
    );
  });

  it.each([
    ['no password_hash', 'users:\n  x:\n    role: viewer\n'],
    ['an empty password_hash', 'users:\n  x:\n    password_hash: ""\n    role: viewer\n'],
    ['role root', 'users:\n  x:\n    password_hash: h\n    role: root\n'],
    ['an entry that is not a mapping', 'users:\n  x: 3\n'],
  ])('ignores %s', (_, text) => {
    const dir = tmp({ 'users.yml': text });
    const { users, log } = read(dir);
    expect(users.size).toBe(0);
    expect(log).toEqual([needs(join(dir, 'users.yml'), 'x')]);
  });

  it('refuses a users value that is not a mapping', () => {
    const dir = tmp({ 'users.yml': 'users:\n  - alice\n  - bob\n' });
    const { users, log } = read(dir);
    expect(users.size).toBe(0);
    expect(log).toEqual([
      `WebUI users file ${join(dir, 'users.yml')}: "users" must be a mapping of user names`,
    ]);
  });

  it.each([
    ['an empty file', ''],
    ['users: alone', 'users:\n'],
    ['a top-level list', '- a\n- b\n'],
  ])('is silent for %s', (_, text) => {
    const { users, log } = read(tmp({ 'users.yml': text }));
    expect(users.size).toBe(0);
    expect(log).toEqual([]);
  });

  it('logs a YAML error and still reads the other files', () => {
    const dir = tmp({ 'users.yml': 'users: [\n', 'users.d/a.yml': entry('bob') });
    const { users, log } = read(dir);
    expect([...users.keys()]).toEqual(['bob']);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatch(
      new RegExp(`^Can not read WebUI users file ${join(dir, 'users.yml')}: .+`)
    );
    expect(log[0]).not.toContain('\n');
  });

  it('logs a directory as EISDIR', () => {
    const dir = tmp({ 'users.yml': entry('bob') });
    mkdirSync(join(dir, 'users.d/x.yml'), { recursive: true });
    const { users, log } = read(dir);
    expect(users.has('bob')).toBe(true);
    expect(log).toEqual([`Can not read WebUI users file ${join(dir, 'users.d/x.yml')}: EISDIR`]);
  });

  it('logs a missing users.yml as ENOENT and reads users.d', () => {
    const dir = tmp({ 'users.d/a.yml': entry('bob') });
    const { users, log } = read(dir);
    expect(users.has('bob')).toBe(true);
    expect(log).toEqual([`Can not read WebUI users file ${join(dir, 'users.yml')}: ENOENT`]);
  });

  it('skips hidden files and other extensions in users.d', () => {
    const dir = tmp({
      'users.yml': entry('bob'),
      'users.d/.hidden.yml': entry('h'),
      'users.d/x.yaml': entry('y'),
    });
    const { users } = read(dir);
    expect([...users.keys()]).toEqual(['bob']);
  });

  it('keeps the last of two equal keys, as PyYAML does', () => {
    const text =
      'users:\n  bob:\n    password_hash: first\n    role: viewer\n  bob:\n    password_hash: last\n    role: admin\n';
    const dir = tmp({ 'users.yml': text });
    const { users, log } = read(dir);
    expect(users.get('bob')).toEqual({ passwordHash: 'last', role: 'admin' });
    expect(log).toEqual([]);
  });

  describe('re-reading', () => {
    it('sees a rewritten file', () => {
      const dir = tmp({ 'users.yml': entry('akim', 'viewer') });
      const { reader } = read(dir);
      writeFileSync(join(dir, 'users.yml'), entry('akim', 'admin') + '# longer\n');
      expect(reader().get('akim')?.role).toBe('admin');
    });

    it('sees a new file in users.d', () => {
      const dir = tmp({ 'users.yml': entry('bob') });
      const { reader } = read(dir);
      mkdirSync(join(dir, 'users.d'));
      writeFileSync(join(dir, 'users.d/c.yml'), entry('carl'));
      expect(reader().has('carl')).toBe(true);
    });

    it('logs a broken file once while nothing changes', () => {
      const dir = tmp({ 'users.yml': 'users: [\n' });
      const { reader, log } = read(dir);
      reader();
      reader();
      expect(log).toHaveLength(1);
    });
  });
});

describe('createUsersSource', () => {
  const source = (dir: string) => createUsersSource(dir, () => {});

  it('gives the users', () =>
    expect(
      source(tmp({ 'users.yml': entry('bob') }))
        .users()
        .has('bob')
    ).toBe(true));

  it('is not readable without users.yml, and is once it is written', () => {
    const dir = tmp({ 'users.d/a.yml': entry('bob') });
    const users = source(dir);
    expect(users.readable()).toBe(false);
    expect(users.fault()).toBe('ENOENT');
    writeFileSync(join(dir, 'users.yml'), entry('carl'));
    expect(users.readable()).toBe(true);
    expect(users.fault()).toBeNull();
  });

  it('is not readable when users.yml is not YAML', () => {
    const dir = tmp({ 'users.yml': entry('bob') });
    const users = source(dir);
    expect(users.readable()).toBe(true);
    writeFileSync(join(dir, 'users.yml'), 'users: [\n');
    expect(users.readable()).toBe(false);
    // The first line only: the parser goes on with the lines around the error.
    expect(users.fault()).toMatch(/^Flow sequence .+ at line 2, column 1:$/);
  });

  it('stays readable when only a users.d file is broken', () => {
    const users = source(tmp({ 'users.yml': entry('bob'), 'users.d/a.yml': 'users: [\n' }));
    expect(users.readable()).toBe(true);
    expect(users.fault()).toBeNull();
  });

  // root reads anything, so the permission check cannot fail there.
  it.skipIf(process.getuid?.() === 0)('is not readable in a directory it cannot enter', () => {
    const dir = tmp({ 'users.yml': entry('bob') });
    chmodSync(dir, 0o000);
    try {
      const log: string[] = [];
      const users = createUsersSource(dir, (line) => log.push(line));
      expect(users.readable()).toBe(false);
      expect(log).toEqual([`Can not read WebUI users file ${join(dir, 'users.yml')}: EACCES`]);
    } finally {
      chmodSync(dir, 0o755);
    }
  });

  // A kernel may stamp a file's times a few milliseconds apart at best.
  const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

  // root reads anything, so the permission check cannot fail there.
  it.skipIf(process.getuid?.() === 0)('sees a change of permissions, both ways', async () => {
    const dir = tmp({ 'users.yml': entry('bob') });
    const path = join(dir, 'users.yml');
    chmodSync(path, 0o000);
    const users = source(dir);
    expect(users.readable()).toBe(false);
    const first = users.version();
    await tick();
    chmodSync(path, 0o644);
    expect(users.readable()).toBe(true);
    expect(users.version()).toBe(first + 1);
    await tick();
    chmodSync(path, 0o000);
    expect(users.readable()).toBe(false);
  });

  it('counts the times the files are read', () => {
    const dir = tmp({ 'users.yml': entry('bob') });
    const users = source(dir);
    const first = users.version();
    expect(users.version()).toBe(first);
    users.users();
    expect(users.version()).toBe(first);
    writeFileSync(join(dir, 'users.yml'), entry('bob', 'admin'));
    expect(users.version()).toBe(first + 1);
  });
});

describe('the limit of failed logins', () => {
  const DEFAULTS = { maxFailures: 10, failureWindow: 300 };
  function limitOf(files: Record<string, string>) {
    const dir = tmp(files);
    const log: string[] = [];
    const users = createUsersSource(dir, (line) => log.push(line));
    return { dir, log, users, limit: users.limit() };
  }

  it('is the one of the packs when users.yml has none', () => {
    const { limit, log } = limitOf({ 'users.yml': entry('bob') });
    expect(limit).toEqual(DEFAULTS);
    expect(log).toEqual([]);
  });

  it('is read in users.yml, and again when it changes', () => {
    const { dir, users, limit, log } = limitOf({
      'users.yml': `login:\n  max_failures: 3\n  failure_window: 60\n${entry('bob')}`,
    });
    expect(limit).toEqual({ maxFailures: 3, failureWindow: 60 });
    writeFileSync(join(dir, 'users.yml'), `login:\n  max_failures: 5\n${entry('bob')}`);
    expect(users.limit()).toEqual({ ...DEFAULTS, maxFailures: 5 });
    expect(log).toEqual([]);
  });

  it('is not read in users.d', () => {
    const { limit } = limitOf({
      'users.yml': entry('bob'),
      'users.d/a.yml': 'login:\n  max_failures: 1000\n',
    });
    expect(limit).toEqual(DEFAULTS);
  });

  it.each(['0', '-1', '2.5', 'true', '"10"', '.inf', '[3]', ''])(
    'takes the default for "%s", with a line in the log',
    (value) => {
      const { dir, limit, log } = limitOf({
        'users.yml': `login:\n  max_failures: ${value}\n  failure_window: 60\n`,
      });
      expect(limit).toEqual({ maxFailures: 10, failureWindow: 60 });
      expect(log).toEqual([
        `WebUI users file ${join(dir, 'users.yml')}: login max_failures must be a positive integer, 10 used`,
      ]);
    }
  );

  it('takes the defaults for a login that is not a mapping, with a line in the log', () => {
    const { dir, limit, log } = limitOf({ 'users.yml': 'login: 3\n' });
    expect(limit).toEqual(DEFAULTS);
    expect(log).toEqual([
      `WebUI users file ${join(dir, 'users.yml')}: "login" must be a mapping, defaults used`,
    ]);
  });

  it('is the default one while users.yml cannot be read', () => {
    const { dir, users } = limitOf({ 'users.yml': 'login:\n  max_failures: 3\n' });
    writeFileSync(join(dir, 'users.yml'), 'login: [');
    expect(users.limit()).toEqual(DEFAULTS);
  });
});
