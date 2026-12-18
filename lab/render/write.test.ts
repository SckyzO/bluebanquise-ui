import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeRender } from './write';

describe('writeRender', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'lab-render-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('creates the files and their directories', () => {
    const counts = writeRender(
      dir,
      new Map([
        ['a/b.yml', 'b\n'],
        ['c.yml', 'c\n'],
      ])
    );
    expect(readFileSync(join(dir, 'a/b.yml'), 'utf8')).toBe('b\n');
    expect(readFileSync(join(dir, 'c.yml'), 'utf8')).toBe('c\n');
    expect(counts).toEqual({ written: 2, removed: 0 });
  });

  it('removes the files it no longer holds but never a directory, nor changes an inode', () => {
    writeRender(
      dir,
      new Map([
        ['a/b.yml', 'b\n'],
        ['c.yml', 'c\n'],
      ])
    );
    const before = [statSync(dir).ino, statSync(join(dir, 'a')).ino];
    const counts = writeRender(dir, new Map([['c.yml', 'c2\n']]));
    expect(existsSync(join(dir, 'a/b.yml'))).toBe(false);
    expect(statSync(join(dir, 'a')).isDirectory()).toBe(true);
    expect(readFileSync(join(dir, 'c.yml'), 'utf8')).toBe('c2\n');
    expect([statSync(dir).ino, statSync(join(dir, 'a')).ino]).toEqual(before);
    expect(counts).toEqual({ written: 1, removed: 1 });
  });

  it('creates the directory itself when it does not exist', () => {
    const sub = join(dir, 'x/y');
    mkdirSync(dir, { recursive: true });
    expect(writeRender(sub, new Map([['f.yml', 'f\n']]))).toEqual({ written: 1, removed: 0 });
    expect(readFileSync(join(sub, 'f.yml'), 'utf8')).toBe('f\n');
  });
});
