import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** Every file under `dir`, as paths relative to it. */
const listFiles = (dir: string, prefix = ''): string[] =>
  readdirSync(join(dir, prefix), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? listFiles(dir, join(prefix, e.name)) : [join(prefix, e.name)]
  );

/**
 * Writes `files` under `dir` in place and removes the files it does not hold. It never removes a
 * directory: a bind mount follows a directory's inode, so a render under a running lab must keep them.
 */
export function writeRender(
  dir: string,
  files: ReadonlyMap<string, string>
): { written: number; removed: number } {
  mkdirSync(dir, { recursive: true });
  const stale = listFiles(dir).filter((f) => !files.has(f));
  for (const f of stale) rmSync(join(dir, f));
  for (const [f, text] of files) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    writeFileSync(join(dir, f), text);
  }
  return { written: files.size, removed: stale.length };
}
