import { describe, expect, it } from 'vitest';
import type { LogLine } from '../../data/model';
import { LOG_QUERY_LIMIT } from '../../data/logQuery';
import { MAX_LINES, toViewerLine } from './lines';

const line = (n: number, over: Partial<LogLine> = {}): LogLine => ({
  id: `l${n}`,
  ts: n,
  host: 'c001',
  unit: 'sshd',
  level: 'info',
  text: `line ${n}`,
  ...over,
});

describe('MAX_LINES', () => {
  // An answer that is full may have left older lines out. The view then keeps fewer lines than the
  // answer has, so none is missing between two lines on screen.
  it('is less than a query asks for', () => {
    expect(LOG_QUERY_LIMIT).toBeGreaterThan(MAX_LINES);
  });
});

describe('toViewerLine', () => {
  it('maps warning to warn, the host to the source and the unit to the message', () => {
    expect(toViewerLine(line(1, { level: 'warning' }))).toMatchObject({
      level: 'warn',
      source: 'c001',
      message: 'sshd: line 1',
      fields: { host: 'c001', unit: 'sshd', level: 'warning' },
    });
  });
});
