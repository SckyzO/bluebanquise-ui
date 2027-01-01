import { describe, expect, it } from 'vitest';
import type { Service } from './services';
import {
  DEFAULT_SERVICE_JOBS,
  halfHoursOf,
  halfHoursText,
  isOver,
  HALF_HOUR_MS,
  HALF_HOURS,
  type HalfHour,
  type JobsDay,
} from './servicesDay';

const NOW = Date.UTC(2026, 11, 11, 9);
type Up = boolean | null;
/** A day of a job: up, but for the half hours given, counted back from the last one, 0. */
const day = (holes: Record<number, Up> = {}): Up[] =>
  Array.from({ length: HALF_HOURS }, (_, i) => {
    const back = HALF_HOURS - 1 - i;
    return back in holes ? holes[back]! : true;
  });
const SUPERVISION = 'bluebanquise_supervision';
const PROMETHEUS = 'prometheus_master';
const answer = (up: Record<string, Up[]>): JobsDay => ({
  end: NOW,
  up: new Map(Object.entries(up)),
});
const service = (
  id: Service['id'],
  state: Service['state'] = 'ok',
  since: number | null = NOW
): Pick<Service, 'id' | 'state' | 'since'> => ({ id, state, since });
const marks = (of: ReturnType<typeof service>, kept: JobsDay, now = NOW) =>
  halfHoursOf(of, DEFAULT_SERVICE_JOBS, kept, now);
/** The half hours that are not up, counted back from the last one, 0. */
const others = (all: HalfHour[] | null) =>
  Object.fromEntries(
    all!.flatMap((mark, i) => (mark === 'up' ? [] : [[HALF_HOURS - 1 - i, mark]]))
  );

describe('the half hours of a service', () => {
  it('is up, down for a part of it, or not known with no sample', () => {
    const kept = answer({ [SUPERVISION]: day({ 10: false, 20: null }), [PROMETHEUS]: day() });
    expect(marks(service('supervision'), kept)).toHaveLength(48);
    expect(others(marks(service('supervision'), kept))).toEqual({ 10: 'down', 20: 'unknown' });
    expect(others(marks(service('prometheus'), kept))).toEqual({});
  });

  it('has none for a service that nothing measures, and for a job with no series', () => {
    const kept = answer({ [PROMETHEUS]: day() });
    expect(marks(service('operation'), kept)).toBeNull();
    expect(marks(service('slurm'), kept)).toBeNull();
    // No job by default.
    expect(marks(service('loki'), kept)).toBeNull();
    expect(marks(service('alertmanager'), kept)).toBeNull();
  });

  it('is a stop of Prometheus when every line lacks it, and of it alone', () => {
    const kept = answer({
      [SUPERVISION]: day({ 5: null, 6: null, 9: null }),
      [PROMETHEUS]: day({ 5: null, 6: null, 8: null }),
    });
    // 8: another job has a sample, so Prometheus ran.
    expect(others(marks(service('prometheus'), kept))).toEqual({
      5: 'down',
      6: 'down',
      8: 'unknown',
    });
    expect(others(marks(service('supervision'), kept))).toEqual({
      5: 'unknown',
      6: 'unknown',
      9: 'unknown',
    });
  });

  it('knows nothing of the time before the first sample: Prometheus may be new', () => {
    const since: Record<number, Up> = { 45: null, 46: null, 47: null };
    const kept = answer({ [PROMETHEUS]: day({ ...since, 3: null }) });
    expect(others(marks(service('prometheus'), kept))).toEqual({
      45: 'unknown',
      46: 'unknown',
      47: 'unknown',
      3: 'down',
    });
  });

  it('ends with the present: down while the service is', () => {
    const kept = answer({ [SUPERVISION]: day(), [PROMETHEUS]: day() });
    expect(others(marks(service('supervision', 'down'), kept))).toEqual({ 0: 'down' });
    expect(others(marks(service('supervision', 'down', null), kept))).toEqual({ 0: 'down' });
    for (const state of ['old', 'waiting'] as const) {
      expect(others(marks(service('supervision', state), kept))).toEqual({});
    }
  });

  it('moves an answer kept for a time back, with what is known since', () => {
    const kept = answer({ [SUPERVISION]: day({ 1: false }), [PROMETHEUS]: day() });
    const later = NOW + 2 * HALF_HOUR_MS;
    expect(others(marks(service('prometheus', 'down', NOW + 1000), kept, later))).toEqual({
      0: 'down',
      1: 'down',
    });
    expect(others(marks(service('supervision'), kept, later))).toEqual({
      0: 'unknown',
      1: 'unknown',
      3: 'down',
    });
    // Silent for the last half hour only.
    const late = service('prometheus', 'down', later - 1000);
    expect(others(marks(late, kept, later))).toEqual({ 0: 'down', 1: 'unknown' });
  });

  it('has none once nothing of the answer is of the last 24 hours', () => {
    const kept = answer({ [PROMETHEUS]: day() });
    const later = NOW + HALF_HOURS * HALF_HOUR_MS;
    expect(marks(service('prometheus', 'down', NOW), kept, later)).toBeNull();
    expect(isOver(kept, later)).toBe(true);
    expect(isOver(kept, NOW + HALF_HOUR_MS)).toBe(false);
  });
});

describe('the half hours in words', () => {
  const of = (down: number, unknown: number): HalfHour[] =>
    Array.from({ length: 48 }, (_, i) =>
      i < down ? 'down' : i < down + unknown ? 'unknown' : 'up'
    );
  it.each([
    [0, 0, 'Up for the last 24 hours'],
    [1, 0, 'Down in 1 of the last 48 half hours'],
    [2, 3, 'Down in 2 of the last 48 half hours, not known in 3'],
    [0, 47, 'Up in the last 24 hours, not known in 47 of the 48 half hours'],
    [0, 48, 'Not known in the last 24 hours'],
  ])('with %i down and %i not known', (down, unknown, text) => {
    expect(halfHoursText(of(down, unknown))).toBe(text);
  });
});
