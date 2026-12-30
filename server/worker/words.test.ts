import { expect, it } from 'vitest';
import { entryText, wordsOf } from './words';

it.each([
  ['the text on one line', ' No\0\troom:\r\n \u001b[31mfull\u2028', 'No room: [31mfull'],
  [
    'the node by no name',
    'c001: c001 is busy, not c0011 nor c001.example',
    'the node: the node is busy, not c0011 nor c001.example',
  ],
  ['nothing for nothing', '\0\n', ''],
])('the words of a pack are %s', (_, said, words) => {
  expect(wordsOf(said, 'c001')).toBe(words);
});

it('and at most 200 characters', () => {
  expect(wordsOf('x'.repeat(200))).toBe('x'.repeat(200));
  expect(wordsOf('x'.repeat(201))).toBe(`${'x'.repeat(199)}…`);
});

it('an entry is cut to what the store keeps, with room for its end', () => {
  expect(entryText('x'.repeat(1000))).toBe('x'.repeat(1000));
  expect(entryText('x'.repeat(1001))).toBe(`${'x'.repeat(999)}…`);
  expect(entryText('x'.repeat(1000), 30)).toBe(`${'x'.repeat(969)}…`);
});
