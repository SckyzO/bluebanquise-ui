import { describe, expect, it } from 'vitest';
import lokiQueryRange from '../fixtures/loki-query-range.json';
import { DEFAULT_CONFIG } from '../../config';
import type { LokiQueryResponse } from '../wire';
import { fromLoki as read } from './loki';

// A JSON array is typed string[], never the [time, line] tuple of Loki: cast through unknown.
const loki = lokiQueryRange as unknown as LokiQueryResponse;

const { labels } = DEFAULT_CONFIG.logs;
const fromLoki = (r: LokiQueryResponse) => read(r, labels);

describe('fromLoki', () => {
  it('merges two streams into one list sorted by time, oldest first', () => {
    const lines = fromLoki(loki);
    expect(lines.map((l) => l.ts)).toEqual([
      1_794_746_668_250, 1_794_746_669_000, 1_794_746_670_500, 1_794_746_671_000,
    ]);
    expect(lines.map((l) => l.host)).toEqual(['c017', 'mg1', 'c017', 'mg1']);
  });

  it('maps the host, unit and level labels', () => {
    const [first, second] = fromLoki(loki);
    expect(first).toMatchObject({
      host: 'c017',
      unit: 'kernel',
      level: 'error',
      text: 'EXT4-fs error (device nvme0n1p3): ext4_find_entry:1455: inode #131074: comm ls: reading directory lblock 0',
    });
    expect(second).toMatchObject({ host: 'mg1', unit: 'slurmctld', level: 'info' });
  });

  it('gives every line a unique id that does not depend on the order of the answer', () => {
    const lines = fromLoki(loki);
    expect(new Set(lines.map((l) => l.id)).size).toBe(lines.length);
    const reversed: LokiQueryResponse = {
      ...loki,
      data: {
        ...loki.data,
        result: [...loki.data.result].reverse().map((s) => ({
          ...s,
          values: [...s.values].reverse(),
        })),
      },
    };
    expect(fromLoki(reversed).map((l) => l.id)).toEqual(lines.map((l) => l.id));
  });

  it('a stream without a label gives null for it', () => {
    const lines = fromLoki({
      status: 'success',
      data: {
        resultType: 'streams',
        result: [{ stream: { job: 'syslog' }, values: [['1794746671000000000', 'x']] }],
      },
    });
    expect(lines[0]).toMatchObject({ host: null, unit: null, level: null, text: 'x' });
  });

  it('drops one trailing line feed, and no other character', () => {
    const texts = ['a\n', 'b\n\n', ' c ', '\nd'];
    const lines = fromLoki({
      status: 'success',
      data: {
        resultType: 'streams',
        result: [{ stream: {}, values: texts.map((t, i) => [String((i + 1) * 1_000_000), t]) }],
      },
    });
    expect(lines.map((l) => l.text)).toEqual(['a', 'b\n', ' c ', '\nd']);
  });

  it('tells apart two lines that differ only by the line feed', () => {
    const lines = fromLoki({
      status: 'success',
      data: {
        resultType: 'streams',
        result: [
          {
            stream: {},
            values: [
              ['1000000', 'a'],
              ['1000000', 'a\n'],
            ],
          },
        ],
      },
    });
    expect(lines.map((l) => l.text)).toEqual(['a', 'a']);
    expect(new Set(lines.map((l) => l.id)).size).toBe(2);
  });

  /** The one line of a stream with these labels. */
  const lineOf = (stream: Record<string, string>, on = labels) =>
    read(
      {
        status: 'success',
        data: { resultType: 'streams', result: [{ stream, values: [['1000000', 'x']] }] },
      },
      on
    )[0]!;

  it('reads the labels the site names', () => {
    const on = { host: 'nodename', unit: 'service_name', level: 'severity', group: null };
    const stream = {
      nodename: 'c017',
      service_name: 'sshd',
      severity: 'WARN',
      host: 'x',
      app: 'y',
    };
    expect(lineOf(stream, on)).toMatchObject({ host: 'c017', unit: 'sshd', level: 'warning' });
    expect(lineOf({ host: 'x', app: 'y', level: 'info' }, on)).toMatchObject({
      host: null,
      unit: null,
      level: null,
    });
  });

  it('reads a level in any of its names, and keeps the line of one it does not know', () => {
    expect(lineOf({ level: 'informational' }).level).toBe('info');
    expect(lineOf({ level: 'crit' }).level).toBe('error');
    expect(lineOf({ level: 'verbose' })).toMatchObject({ level: null, text: 'x' });
  });
});
