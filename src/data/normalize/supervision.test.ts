import { describe, expect, it } from 'vitest';
import type { SupervisionEvents } from '../wire';
import { fromSupervisionEvents } from './supervision';

// Shapes from bluebanquise_supervision (lib/common.py read_events, README "Probe jobs") and
// bluebanquise_operation (lib/common.py request_job).
describe('fromSupervisionEvents', () => {
  const events: Record<string, SupervisionEvents> = {
    c001: {
      events: [
        { number: 1, kind: 'Error', time: '2026-11-05T10:15:00+01:00', message: 'Failed: ssh' },
        {
          number: 2,
          kind: 'Action',
          time: '2026-11-05T10:15:02+01:00',
          message: 'on_fail exited with code 0',
        },
        {
          number: 3,
          kind: 'Acknowledge',
          time: '2026-11-05T11:00:00+01:00',
          by: 'jdoe',
          message: 'disk replaced',
        },
      ],
    },
    c002: {
      events: [
        {
          number: 1,
          kind: 'Note',
          time: '2026-11-05T10:30:00+01:00',
          by: 'jdoe',
          message: 'seen',
        },
      ],
    },
  };

  it('gives the events of every host, newest first, times in ms', () => {
    const list = fromSupervisionEvents(events);
    expect(list.map((e) => `${e.host}#${e.kind}`)).toEqual([
      'c001#Acknowledge',
      'c002#Note',
      'c001#Action',
      'c001#Error',
    ]);
    expect(list[3]).toEqual({
      id: 'supervision/c001/1',
      ts: Date.UTC(2026, 10, 5, 9, 15, 0),
      host: 'c001',
      src: 'supervision',
      kind: 'Error',
      text: 'Failed: ssh',
      user: 'supervision',
    });
  });

  it('an event of the probe daemon has no author, a user event has one', () => {
    const list = fromSupervisionEvents(events);
    expect(list.map((e) => e.user)).toEqual(['jdoe', 'jdoe', 'supervision', 'supervision']);
  });

  it('gives every event a unique id', () => {
    const list = fromSupervisionEvents(events);
    expect(new Set(list.map((e) => e.id)).size).toBe(list.length);
  });
});
