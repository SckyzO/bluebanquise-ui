import { beforeEach, describe, expect, it } from 'vitest';
import { audit } from '../../src/sim/jobs';
import { createWorld, type World } from '../../src/sim/world';
import { createJournalPrinter } from './journal';
import { createWorldRef } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);

let w: World;
let printed: string[];
let print: () => void;

function write(n: number): void {
  audit(w, {
    user: 'jdoe',
    pack: 'supervision',
    action: 'acknowledge',
    hosts: [`c00${n}`],
    result: 'ok',
    message: `line ${n}`,
  });
}

// The lines of the journal, oldest first.
const held = () => w.journal.map((j) => j.line).reverse();

beforeEach(() => {
  w = createWorld(NOW);
  // The run's past: written before the printer.
  write(0);
  printed = [];
  print = createJournalPrinter(
    () => w,
    (entry) => printed.push(entry.line)
  );
});

describe('the journal printer', () => {
  it('prints nothing of what came before it', () => {
    expect(printed).toEqual([]);
    print();
    expect(printed).toEqual([]);
  });

  it('prints the new lines, oldest first, then nothing more', () => {
    write(1);
    write(2);
    print();
    expect(printed).toEqual(held().slice(1));
    expect(printed[0]).toContain('message="line 1"');
    expect(printed[1]).toContain('message="line 2"');
    print();
    expect(printed).toHaveLength(2);
  });

  it('prints every line held once the last one printed has left the journal', () => {
    w.caps.events = 3;
    for (let n = 1; n <= 5; n++) write(n);
    print();
    expect(printed).toEqual(held());
    expect(printed.map((line) => line.match(/message="(.*)"/)?.[1])).toEqual([
      'line 3',
      'line 4',
      'line 5',
    ]);
  });
});

describe('the journal printer output', () => {
  it('gives the whole entry, with its time and its pack', () => {
    const entries: World['journal'] = [];
    const printer = createJournalPrinter(
      () => w,
      (entry) => entries.push(entry)
    );
    write(1);
    printer();
    expect(entries).toEqual([w.journal[0]]);
    expect(entries[0].pack).toBe('supervision');
    expect(entries[0].ts).toBe(w.journal[0].ts);
    expect(entries[0].line).toContain('message="line 1"');
  });
});

describe('the journal printer over a renewed world', () => {
  it("passes over the new world's lines, then prints its new ones and none of the old", () => {
    const ref = createWorldRef(w);
    const out: string[] = [];
    const printer = createJournalPrinter(ref.get, (entry) => out.push(entry.line));
    write(1);
    const old = w;
    w = ref.renew(NOW + 5000);
    write(7);
    printer();
    // The new world's line 7 was written before the printer saw the new world: the past.
    expect(out).toEqual([]);
    write(8);
    audit(old, {
      user: 'jdoe',
      pack: 'supervision',
      action: 'acknowledge',
      hosts: ['c001'],
      result: 'ok',
      message: 'old line',
    });
    printer();
    expect(out).toHaveLength(1);
    expect(out[0]).toContain('message="line 8"');
  });
});
