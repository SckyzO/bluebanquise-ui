import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addLogbookEntry, addNote } from './bbui';
import { createSimulatorSource } from './index';
import { power } from './operation';
import { STEPS } from './steps';
import { ack, maintStart, maintStop, probe } from './supervision';
import { createWorld, tick, type World } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);

// What a busy demo asks for every 5 s: c001 goes off and comes back and is acknowledged, four hosts start or
// end maintenance, one is probed, and the store gets a note. Every store grows far past its cap.
interface Calls {
  power(hosts: string[], action: 'on' | 'off', user: string): void;
  ack(hosts: string[], reason: string, user: string): void;
  maintStart(hosts: string[], reason: string, user: string): void;
  maintStop(hosts: string[], reason: string, user: string): void;
  probe(hosts: string[], user: string): void;
  addNote(host: string, text: string, user: string): void;
  addLogbookEntry(host: string, text: string, user: string): void;
}

function churn(calls: Calls, round: number) {
  calls.power(['c001'], round % 2 === 0 ? 'off' : 'on', 'jdoe');
  calls.ack(['c001'], `ack ${round}`, 'jdoe');
  const maintenance = ['c002', 'c003', 'c005', 'c006'];
  if (round % 2 === 0) calls.maintStart(maintenance, `round ${round}`, 'jdoe');
  else calls.maintStop(maintenance, `round ${round}`, 'jdoe');
  calls.probe(['c004'], 'jdoe');
  calls.addNote('c007', `store note ${round}`, 'jdoe');
  calls.addLogbookEntry('c007', `store entry ${round}`, 'jdoe');
}

function expectWorldCaps(w: World) {
  expect(w.logs).toHaveLength(2000);
  expect(w.events).toHaveLength(400);
  expect(w.journal).toHaveLength(400);
  expect(w.actions).toHaveLength(60);
  expect(Math.max(...w.hosts.map((h) => h.console.length))).toBe(400);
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
      addNote: (host, text, user) => void addNote(w, host, text, user),
      addLogbookEntry: (host, text, user) =>
        void addLogbookEntry(w, host, { text, part: null, serial: null, ticket: null }, user),
    };
    for (let t = 1; t <= 10_000; t++) {
      if (t % 5 === 0) churn(calls, t / 5);
      tick(w, NOW + t * 1000, STEPS);
    }
    expect(w.now).toBe(NOW + 10_000_000);
    expectWorldCaps(w);
    expect(w.bbui.notes.length + w.bbui.logbook.length).toBe(200);
  });

  describe('through the source', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(NOW);
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('hold in the snapshot: logs, events, jobs, notifications', () => {
      const world = createWorld(NOW);
      const source = createSimulatorSource(world);
      source.subscribe(() => {});
      for (let round = 1; round <= 100; round++) {
        churn(
          {
            ...source.act,
            addNote: source.store.addNote,
            // The source has no logbook write yet: the world takes it.
            addLogbookEntry: (host, text, user) =>
              void addLogbookEntry(
                world,
                host,
                { text, part: null, serial: null, ticket: null },
                user
              ),
          },
          round
        );
        vi.advanceTimersByTime(5000);
      }
      expect(world.now).toBe(NOW + 500_000);
      expectWorldCaps(world);
      expect(world.bbui.notes.length + world.bbui.logbook.length).toBe(200); // 202 written

      const s = source.getSnapshot();
      expect(s.logs).toHaveLength(2000);
      expect(s.actions).toHaveLength(60);
      expect(s.events).toHaveLength(400);
      expect(s.events.some((e) => e.kind === 'Firing')).toBe(true);
      expect(s.events.some((e) => e.kind === 'Resolved')).toBe(true);
      expect(s.notifications).toHaveLength(40);
    }, 30_000);
  });
});
