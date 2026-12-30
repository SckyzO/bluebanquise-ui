// The alerts of the last 24 hours, hour by hour: what Prometheus would answer from its ALERTS
// series. The world keeps the alerts that ended for as long.
import type { AlertsHour } from '../data/model';
import { hash } from './metrics';
import type { EndedAlert, SimAlert, World } from './world';

const MIN = 60_000;
const HOUR = 60 * MIN;
const HOURS = 24;
/** The most a storm leaves behind. */
export const ENDED_ALERTS = 5000;

/** What tells an alert from the others: its name and its host. */
export const keyOf = (a: SimAlert) => `${a.name}|${a.host ?? ''}`;

/** Keeps the alerts that end at `now`, but for those that never fired, and forgets the oldest. */
export function keepEnded(w: World, alerts: readonly SimAlert[], now: number): void {
  const ended = w.endedAlerts;
  for (const a of alerts) {
    if (a.state === 'pending') continue;
    ended.push({ key: keyOf(a), severity: a.severity, since: a.since, endedAt: now });
  }
  const since = now - HOURS * HOUR;
  const kept = ended.findIndex((a) => a.endedAt > since);
  const old = kept === -1 ? ended.length : kept;
  ended.splice(0, Math.max(old, ended.length - ENDED_ALERTS));
}

/**
 * The alerts of the day before the demo starts, all over by then, the first to end first: the demo
 * has no such past. About one an hour for 250 hosts, from a hash, so nothing draws from `w.rand`.
 * Nothing reads their names: in their key, the severity stands for it.
 */
export function pastAlerts({ hosts, runStart, seed }: World): EndedAlert[] {
  const anHour = Math.max(1, hosts.length / 250);
  const past = Array.from({ length: HOURS }, (_, hour): EndedAlert[] => {
    const count = Math.round(anHour * (0.4 + 1.6 * hash(hour, 61, seed)));
    return Array.from({ length: count }, (_, n) => {
      const draw = (k: number) => hash(hour * 1000 + n, k, seed);
      const kind = draw(62);
      const severity = kind < 0.3 ? 'critical' : kind < 0.8 ? 'warning' : 'info';
      const ago = (hour + draw(63)) * HOUR;
      const since = runStart - ago;
      const host = hosts[Math.floor(draw(64) * hosts.length)]!.inv.name;
      return {
        key: `${severity}|${host}`,
        severity,
        since,
        endedAt: since + Math.min(ago / 2, (5 + 40 * draw(65)) * MIN),
      };
    });
  });
  return past.flat().sort((a, b) => a.endedAt - b.endedAt);
}

/**
 * How many alerts fired in each of the 24 hours before `end`, the oldest hour first: those that
 * fired at any time of it, silenced or not, each once.
 */
export function alertsDay(w: World, end: number): AlertsHour[] {
  const fired = [
    ...w.endedAlerts,
    ...w.alerts
      .filter((a) => a.state === 'firing')
      .map((a) => ({ key: keyOf(a), severity: a.severity, since: a.since, endedAt: Infinity })),
  ];
  return Array.from({ length: HOURS }, (_, i) => {
    const to = end - (HOURS - 1 - i) * HOUR;
    const seen = new Map(
      fired
        .filter((a) => a.since <= to && a.endedAt > to - HOUR)
        .map((a) => [a.key, a.severity] as const)
    );
    const counts = { critical: 0, warning: 0, info: 0 };
    for (const severity of seen.values()) counts[severity]++;
    return { end: to, counts };
  });
}
