import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { addNote } from './bbui';
import { bbuiHost } from './serialize/bbui';
import { createWorld } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);

describe('addNote', () => {
  it('adds a note at the world clock with the next id', () => {
    const w = createWorld(NOW);
    const first = addNote(w, 'c017', '  Swapped the DIMM  ', 'jdoe');
    w.now += 60_000;
    const second = addNote(w, 'c017', 'Back in production', 'mlefevre');
    expect(first).toEqual({
      id: 'n-2',
      host: 'c017',
      text: 'Swapped the DIMM',
      by: 'jdoe',
      at: NOW,
    });
    expect(second.id).toBe('n-3');
    expect(second.at).toBe(NOW + 60_000);
    expect(w.bbui.notes.slice(0, 2).map((n) => n.id)).toEqual(['n-3', 'n-2']);
  });

  it('refuses an unknown host, a blank or two-line text, and changes nothing', () => {
    const w = createWorld(NOW);
    const before = structuredClone(w.bbui);
    expect(() => addNote(w, 'nope', 'text', 'jdoe')).toThrow('nope');
    expect(() => addNote(w, 'c017', '   ', 'jdoe')).toThrow('A reason is required.');
    expect(() => addNote(w, 'c017', 'one\ntwo', 'jdoe')).toThrow('One line only');
    expect(() => addNote(w, 'c017', 'text', '  ')).toThrow();
    expect(w.bbui).toEqual(before);
  });

  it('the same world gives the same ids and times', () => {
    const run = () => {
      const w = createWorld(NOW);
      addNote(w, 'c017', 'a', 'jdoe');
      w.now += 5000;
      addNote(w, 'c018', 'b', 'jdoe');
      return w.bbui;
    };
    expect(run()).toEqual(run());
  });

  it('keeps caps.store notes, the oldest dropped first', () => {
    const w = createWorld(NOW);
    for (let i = 0; i < w.caps.store + 1; i++) addNote(w, 'c017', `note ${i}`, 'jdoe');
    expect(w.bbui.notes).toHaveLength(200);
    // The seed was the oldest, then the first two notes.
    expect(w.bbui.notes.some((n) => n.id === 'n-1' || n.id === 'n-2')).toBe(false);
    expect(w.bbui.notes[0].id).toBe('n-202');
  });

  it('a new world has only the seeds', () => {
    expect(createWorld(NOW).bbui.notes).toEqual([
      {
        id: 'n-1',
        host: 'g013',
        text: 'Firmware 96.00.AF staged, waiting for vendor ack',
        by: 'mlefevre',
        at: NOW - 4 * 3_600_000,
      },
    ]);
  });
});

describe('bbuiHost', () => {
  it('writes ISO times, newest first', () => {
    const w = createWorld(NOW);
    addNote(w, 'c017', 'old', 'jdoe');
    w.now += 60_000;
    addNote(w, 'c017', 'new', 'mlefevre');
    addNote(w, 'c018', 'elsewhere', 'jdoe');
    expect(bbuiHost(w, 'c017')).toEqual({
      host: 'c017',
      notes: [
        { id: 'n-3', text: 'new', author: 'mlefevre', created_at: '2026-12-11T09:01:00.000Z' },
        { id: 'n-2', text: 'old', author: 'jdoe', created_at: '2026-12-11T09:00:00.000Z' },
      ],
    });
  });

  it('answers an empty list for a host with no note, and throws for an unknown one', () => {
    const w = createWorld(NOW);
    expect(bbuiHost(w, 'c017')).toEqual({ host: 'c017', notes: [] });
    expect(() => bbuiHost(w, 'nope')).toThrow('nope');
  });
});

describe('the store stays deterministic', () => {
  it('uses no real clock, random source or timer', () => {
    for (const file of ['bbui.ts', 'serialize/bbui.ts']) {
      const text = readFileSync(`src/sim/${file}`, 'utf8');
      expect(text).not.toMatch(/Date\.now|Math\.random|setTimeout|setInterval/);
    }
  });
});
