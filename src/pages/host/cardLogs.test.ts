import { describe, expect, it } from 'vitest';
import { JOURNAL_DAY_MS } from '../../data/hostJournal';
import type { LogLine } from '../../data/model';
import { cardLogs } from './cardLogs';

const NOW = Date.UTC(2026, 11, 14, 9, 0, 0);

const line = (id: string, level: string | null, age = 1000): LogLine => ({
  id,
  ts: NOW - age,
  host: 'c017',
  unit: 'kernel',
  level,
  text: id,
});

describe('cardLogs', () => {
  it('keeps the warning, warn, err and crit lines, and a line exactly 24 h old', () => {
    const logs = [
      line('a', 'warning'),
      line('b', 'warn'),
      line('c', 'err'),
      line('d', 'crit'),
      line('e', 'error', JOURNAL_DAY_MS),
    ];
    expect(
      cardLogs(logs, NOW)
        .map((l) => l.id)
        .sort()
    ).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('drops info lines, lines with no level, and a line 24 h and 1 ms old', () => {
    const logs = [
      line('a', 'info'),
      line('b', null),
      line('c', 'error', JOURNAL_DAY_MS + 1),
      line('d', 'error'),
    ];
    expect(cardLogs(logs, NOW).map((l) => l.id)).toEqual(['d']);
  });

  it('keeps the five newest, oldest first', () => {
    const logs = [1, 2, 3, 4, 5, 6, 7].map((n) => line(`l${n}`, 'error', (8 - n) * 1000));
    expect(cardLogs(logs, NOW).map((l) => l.id)).toEqual(['l3', 'l4', 'l5', 'l6', 'l7']);
  });
});
