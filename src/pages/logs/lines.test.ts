import { describe, expect, it } from 'vitest';
import type { LogLine } from '../../data/model';
import { toViewerLine } from './lines';

const line = (n: number, over: Partial<LogLine> = {}): LogLine => ({
  id: `l${n}`,
  ts: n,
  host: 'c001',
  unit: 'sshd',
  level: 'info',
  text: `line ${n}`,
  ...over,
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
