import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActionRecord } from '../data/runAction';
import { ENDED_ALERTS } from './alertsDay';
import { addLogbookEntry, addNote, recordAction } from './bbui';
import { createSimulatorSource } from './index';
import { power } from './operation';
import { STEPS } from './steps';
import { ack, maintStart, maintStop, probe } from './supervision';
import { createWorld, tick, type World } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
// 500 s of the whole cluster through the source, with nine calls every 5 s. CPU bound, and slower
// when make check runs it beside the other files. Nobody reads the snapshots on the way: that none is
// then built, and that reading them changes nothing, is in unread.test.ts.
const SOURCE_CHURN_TIMEOUT = 60_000;

// What a busy demo asks for every 5 s: c001 goes off and comes back and is acknowledged, four hosts start or
// end maintenance, one is probed, the store records each action but the probe, as runAction does, and
// gets a note and a logbook entry. Every store grows far past its cap.
interface Calls {
  power(hosts: string[], action: 'on' | 'off', user: string): void;
  ack(hosts: string[], reason: string, user: string): void;
  maintStart(hosts: string[], reason: string, user: string): void;
  maintStop(hosts: string[], reason: string, user: string): void;
  probe(hosts: string[], user: string): void;
  addNote(hosts: string[], text: string, user: string): void;
  addLogbookEntry(host: string, text: string, user: string): void;
  recordAction(record: ActionRecord, user: string): void;
}

function churn(calls: Calls, round: number) {
  const power = round % 2 === 0 ? 'off' : 'on';
  calls.power(['c001'], power, 'jdoe');
  calls.recordAction({ hosts: ['c001'], action: `Power ${power}`, text: '' }, 'jdoe');
  calls.ack(['c001'], `ack ${round}`, 'jdoe');
  calls.recordAction(
    { hosts: ['c001'], action: 'Acknowledge error', text: `ack ${round}` },
    'jdoe'
  );
  const maintenance = ['c002', 'c003', 'c005', 'c006'];
  if (round % 2 === 0) calls.maintStart(maintenance, `round ${round}`, 'jdoe');
  else calls.maintStop(maintenance, `round ${round}`, 'jdoe');
  const action = round % 2 === 0 ? 'Start maintenance' : 'End maintenance';
  calls.recordAction({ hosts: maintenance, action, text: `round ${round}` }, 'jdoe');
  calls.probe(['c004'], 'jdoe');
  calls.addNote(['c007'], `store note ${round}`, 'jdoe');
  calls.addLogbookEntry('c007', `store entry ${round}`, 'jdoe');
}

function expectWorldCaps(w: World) {
  expect(w.logs).toHaveLength(2000);
  expect(w.events).toHaveLength(400);
  expect(w.journal).toHaveLength(400);
  expect(w.actions).toHaveLength(60);
  expect(Math.max(...w.hosts.map((h) => h.console.length))).toBe(400);
  expect(w.bbui.entries).toHaveLength(500);
  expect(w.endedAlerts.length).toBeLessThanOrEqual(ENDED_ALERTS);
}

describe('caps', () => {
  it('hold in the world after 10 000 ticks', () => {
    const w = createWorld(NOW);
    const calls: Calls = {
      power: (hosts, action, user) => void power(w, hosts, action, user),
      ack: (hosts, reason, user) => void ack(w, hosts, reason, user),
      maintStart: (hosts, reason, user) => void maintStart(w, hosts, reason, user),
      maintStop: (hosts, reason, user) => void maintStop(w, hosts, reason, user),
      probe: (hosts, user) => void probe(w, hosts, user),
      addNote: (hosts, text, user) => void addNote(w, hosts, text, user),
      addLogbookEntry: (host, text, user) =>
        void addLogbookEntry(w, host, { text, part: null, serial: null, ticket: null }, user),
      recordAction: (record, user) => void recordAction(w, record, user),
    };
    for (let t = 1; t <= 10_000; t++) {
      if (t % 5 === 0) churn(calls, t / 5);
      tick(w, NOW + t * 1000, STEPS);
    }
    expect(w.now).toBe(NOW + 10_000_000);
    expectWorldCaps(w);
  }, 30_000);

  describe('through the source', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(NOW);
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it(
      'hold in the snapshot: logs, events, jobs, notifications',
      () => {
        const world = createWorld(NOW);
        const source = createSimulatorSource(world);
        source.subscribe(() => {});
        for (let round = 1; round <= 100; round++) {
          churn(
            {
              ...source.act,
              addNote: source.store.addNote,
              addLogbookEntry: (host, text, user) =>
                void source.store.addLogbookEntry(
                  host,
                  { text, part: null, serial: null, ticket: null },
                  user
                ),
              // DataSource has no recordAction: the churn records into the world.
              recordAction: (record, user) => void recordAction(world, record, user),
            },
            round
          );
          vi.advanceTimersByTime(5000);
        }
        expect(world.now).toBe(NOW + 500_000);
        expectWorldCaps(world); // 509 entries written, the seeds included

        const s = source.getSnapshot();
        expect(s.actions).toHaveLength(60);
        const lines = s.events.filter((e) => e.audit !== undefined);
        expect(s.events).toHaveLength(400 + lines.length);
        expect(lines.length).toBeGreaterThan(0);
        expect(lines.length).toBeLessThanOrEqual(1000);
        expect(s.events.some((e) => e.kind === 'Firing')).toBe(true);
        expect(s.events.some((e) => e.kind === 'Resolved')).toBe(true);
        expect(s.notifications).toHaveLength(40);
      },
      SOURCE_CHURN_TIMEOUT
    );
  });
});
