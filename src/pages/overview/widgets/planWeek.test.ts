import { describe, expect, it } from 'vitest';
import { HOUR, NOW } from '../../operations/fixtures/ops';
import { makePlan } from '../../operations/fixtures/plans';
import { planWeek } from './planWeek';

// NOW is Friday 11 December 2026, 09:00 UTC.
const DAY = 24 * HOUR;
const MIDNIGHT = NOW - 9 * HOUR;
const week = (plans: Parameters<typeof planWeek>[0], now = NOW, timeZone = 'UTC') =>
  planWeek(plans, now, timeZone);
const barOf = (startsAt: number, endsAt: number) => week([makePlan('p-1', startsAt, { endsAt })]);

describe('the week of the plans', () => {
  it('has seven days from today, and a line for now', () => {
    const { days, now } = week([]);
    expect(days).toEqual(['Fri 11', 'Sat 12', 'Sun 13', 'Mon 14', 'Tue 15', 'Wed 16', 'Thu 17']);
    expect(now).toBeCloseTo(9 / (7 * 24), 9);
  });

  it('puts a plan on its day, as wide as it is long', () => {
    const [bar] = barOf(MIDNIGHT + DAY + 8 * HOUR, MIDNIGHT + DAY + 12 * HOUR).bars;
    expect(bar!.left).toBeCloseTo(32 / 168, 9);
    expect(bar!.width).toBeCloseTo(4 / 168, 9);
  });

  it('starts at the left edge a plan that started before today', () => {
    const [bar] = barOf(MIDNIGHT - 2 * HOUR, MIDNIGHT + 12 * HOUR).bars;
    expect(bar!.left).toBe(0);
    expect(bar!.width).toBeCloseTo(12 / 168, 9);
    // One that was due days ago, and that nobody started, has no width left.
    expect(barOf(NOW - 9 * DAY, NOW - 9 * DAY + HOUR).bars[0]).toMatchObject({ left: 0, width: 0 });
  });

  it('cuts at the right edge a plan that ends after the seven days', () => {
    const [bar] = barOf(MIDNIGHT + 6 * DAY, MIDNIGHT + 9 * DAY).bars;
    expect(bar!.left + bar!.width).toBeCloseTo(1, 9);
    expect(bar!.left).toBeCloseTo(6 / 7, 9);
  });

  it('draws one that still runs past its end up to now', () => {
    const late = makePlan('p-1', NOW - 30 * HOUR, { state: 'running', endsAt: NOW - 26 * HOUR });
    const { bars, now } = week([late]);
    expect(bars[0]!.left + bars[0]!.width).toBeCloseTo(now, 9);
  });

  it('has no room for a plan that starts after its last day', () => {
    expect(barOf(MIDNIGHT + 7 * DAY - 1, MIDNIGHT + 8 * DAY).bars).toHaveLength(1);
    expect(barOf(MIDNIGHT + 7 * DAY, MIDNIGHT + 8 * DAY).bars).toEqual([]);
  });

  it('puts the words where there is room for them', () => {
    const sideOf = (from: number, to: number) =>
      barOf(MIDNIGHT + from * DAY, MIDNIGHT + to * DAY).bars[0]!.side;
    expect(sideOf(1, 1.2)).toBe('after');
    expect(sideOf(5, 5.2)).toBe('before');
    expect(sideOf(3, 9)).toBe('before');
    expect(sideOf(0, 7)).toBe('on');
    expect(sideOf(1, 6)).toBe('on');
  });

  it('follows the days of the reader', () => {
    // 23:30 UTC on Friday is already Saturday in Paris.
    const late = MIDNIGHT + 23.5 * HOUR;
    expect(week([], late).days[0]).toBe('Fri 11');
    const paris = week([makePlan('p-1', MIDNIGHT + DAY + 7 * HOUR)], late, 'Europe/Paris');
    expect(paris.days[0]).toBe('Sat 12');
    expect(paris.now).toBeCloseTo(0.5 / 168, 9);
    expect(paris.bars[0]!.left).toBeCloseTo(8 / 168, 9);
  });

  it('keeps a plan in its day when the clocks change', () => {
    // Paris goes back an hour on Sunday 25 October 2026, and forward on Sunday 28 March 2027.
    for (const friday of ['2026-10-23T10:00:00+02:00', '2027-03-26T10:00:00+01:00']) {
      const now = Date.parse(friday);
      const offset = friday.startsWith('2026') ? '+01:00' : '+02:00';
      const monday = new Date(now + 3 * DAY).toISOString().slice(0, 10);
      const startsAt = Date.parse(`${monday}T08:00:00${offset}`);
      const { bars } = week([makePlan('p-1', startsAt)], now, 'Europe/Paris');
      expect(bars[0]!.left).toBeCloseTo((3 * 24 + 8) / 168, 9);
    }
  });
});
