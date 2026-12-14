import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

// The theme's files, as the bundler reads them.
const theme = (name: 'vars' | 'tailwind') =>
  readFileSync(createRequire(import.meta.url).resolve(`@sckyzo/cosmos-theme/${name}`), 'utf8');

const sources = import.meta.glob<string>(['./**/*.{ts,tsx}', '!./**/*.test.{ts,tsx}'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

// A token that Cosmos does not define resolves to nothing: a border falls back to `currentColor`,
// a background to transparent. Nothing else would tell.
describe('the color tokens of the UI', () => {
  it('are all defined by the Cosmos theme', () => {
    const defined = new Set(
      [...(theme('vars') + theme('tailwind')).matchAll(/(--color-[a-z0-9-]+)\s*:/g)].map(
        (m) => m[1]
      )
    );
    expect(defined.size).toBeGreaterThan(50);
    const unknown: string[] = [];
    for (const [file, text] of Object.entries(sources)) {
      for (const [, token] of text.matchAll(/(--color-[a-z0-9-]+)/g)) {
        if (!defined.has(token)) unknown.push(`${file}: ${token}`);
      }
    }
    expect(unknown).toEqual([]);
  });
});
