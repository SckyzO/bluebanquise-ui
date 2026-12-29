import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

// The themes' files, as the bundler reads them.
const theme = (
  name: '@sckyzo/cosmos-theme/vars' | '@sckyzo/cosmos-theme/tailwind' | 'tailwindcss/theme.css'
) => readFileSync(createRequire(import.meta.url).resolve(name), 'utf8');

const sources = import.meta.glob<string>(['./**/*.{ts,tsx}', '!./**/*.test.{ts,tsx}'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

// A token that neither Cosmos nor Tailwind defines resolves to nothing: a border falls back to `currentColor`,
// a background to transparent. Nothing else would tell.
describe('the color tokens of the UI', () => {
  it('are all defined by the theme of Cosmos or of Tailwind', () => {
    const defined = new Set(
      [
        theme('@sckyzo/cosmos-theme/vars'),
        theme('@sckyzo/cosmos-theme/tailwind'),
        theme('tailwindcss/theme.css'),
      ].flatMap((css) => [...css.matchAll(/(--color-[a-z0-9-]+)\s*:/g)].map((m) => m[1]))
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
