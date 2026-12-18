import type { World } from '../../src/sim/world';

// The lab's health: what /lab/api/health gives, and what `wait-healthy` waits on.

export type HealthPart = {
  name: 'site' | 'prometheus' | 'targets' | 'rules' | 'alertmanager';
  ok: boolean;
  detail: string;
};

export type HealthReport = { ok: boolean; parts: HealthPart[] };

type Deps = {
  world(): World;
  now(): number;
  prometheus: string;
  alertmanager: string;
  /** The prod rule files, by name: each must be loaded from a `/rules/prod/` directory. */
  prodRules: readonly string[];
  timeoutMs?: number;
};

const DEFAULT_TIMEOUT_MS = 2000;
const MAX_SITE_LAG_MS = 2000;
const POLL_MS = 1000;
const POLL_CALL_TIMEOUT_MS = 5000;

type Answer = { status: number; json(): Promise<unknown> };

/** One call, with its own timeout. A throw is a timeout (named as such) or the call's error. */
async function call(url: string, timeoutMs: number): Promise<Answer> {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  return response;
}

function describeError(error: unknown, timeoutMs: number): string {
  if (error instanceof Error && error.name === 'TimeoutError')
    return `timed out after ${timeoutMs} ms`;
  const cause =
    error instanceof Error && error.cause instanceof Error ? `: ${error.cause.message}` : '';
  return `${error instanceof Error ? error.message : String(error)}${cause}`;
}

/** Runs one part's check; whatever it throws is that part's failure. */
async function part(
  name: HealthPart['name'],
  timeoutMs: number,
  check: () => Promise<{ ok: boolean; detail: string }>
): Promise<HealthPart> {
  try {
    return { name, ...(await check()) };
  } catch (error) {
    return { name, ok: false, detail: describeError(error, timeoutMs) };
  }
}

async function ready(base: string, timeoutMs: number): Promise<{ ok: boolean; detail: string }> {
  const answer = await call(`${base}/-/ready`, timeoutMs);
  return {
    ok: answer.status === 200,
    detail: answer.status === 200 ? 'ready' : `status ${answer.status}`,
  };
}

type Target = { health: string };
type Rule = { name: string; health: string; lastError?: string };
type Group = { file: string; rules: Rule[] };

async function targetsPart(
  base: string,
  timeoutMs: number
): Promise<{ ok: boolean; detail: string }> {
  const answer = await call(`${base}/api/v1/targets?state=active`, timeoutMs);
  if (answer.status !== 200) return { ok: false, detail: `status ${answer.status}` };
  const body = (await answer.json()) as { data: { activeTargets: Target[] } };
  const targets = body.data.activeTargets;
  const unknown = targets.filter((t) => t.health === 'unknown').length;
  if (unknown > 0)
    return {
      ok: false,
      detail: `${unknown} ${unknown === 1 ? 'target' : 'targets'} not scraped yet`,
    };
  return { ok: true, detail: `${targets.length} targets` };
}

async function rulesPart(
  base: string,
  prodRules: readonly string[],
  timeoutMs: number
): Promise<{ ok: boolean; detail: string }> {
  const answer = await call(`${base}/api/v1/rules`, timeoutMs);
  if (answer.status !== 200) return { ok: false, detail: `status ${answer.status}` };
  const body = (await answer.json()) as { data: { groups: Group[] } };
  const groups = body.data.groups;
  const rules = groups.flatMap((g) => g.rules);
  const failing = rules.find((r) => r.health === 'err');
  if (failing) return { ok: false, detail: `${failing.name}: ${failing.lastError ?? 'error'}` };
  const unknown = rules.filter((r) => r.health === 'unknown').length;
  if (unknown > 0) return { ok: false, detail: `${unknown} rules not evaluated yet` };
  const missing = prodRules.find((f) => !groups.some((g) => g.file.endsWith(`/rules/prod/${f}`)));
  if (missing) return { ok: false, detail: `${missing} not loaded` };
  return { ok: true, detail: `${rules.length} rules` };
}

/** Asks the site's clock, Prometheus and Alertmanager at once. */
export async function checkHealth(deps: Deps): Promise<HealthReport> {
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const lag = deps.now() - deps.world().now;
  const site: HealthPart = { name: 'site', ok: lag < MAX_SITE_LAG_MS, detail: `lag ${lag} ms` };
  const others = await Promise.all([
    part('prometheus', timeoutMs, () => ready(deps.prometheus, timeoutMs)),
    part('targets', timeoutMs, () => targetsPart(deps.prometheus, timeoutMs)),
    part('rules', timeoutMs, () => rulesPart(deps.prometheus, deps.prodRules, timeoutMs)),
    part('alertmanager', timeoutMs, () => ready(deps.alertmanager, timeoutMs)),
  ]);
  const parts = [site, ...others];
  return { ok: parts.every((p) => p.ok), parts };
}

/**
 * Asks `url` once a second until it answers 200 or `deadlineMs` has passed since the first read of `now`.
 * Gives the last report read, or null when none was.
 */
export async function waitHealthy(
  url: string,
  deadlineMs: number,
  deps: { now(): number; sleep(ms: number): Promise<void>; fetch: typeof fetch }
): Promise<HealthReport | null> {
  const end = deps.now() + deadlineMs;
  let last: HealthReport | null = null;
  while (deps.now() < end) {
    try {
      const response = await deps.fetch(url, { signal: AbortSignal.timeout(POLL_CALL_TIMEOUT_MS) });
      const report = (await response.json()) as HealthReport;
      last = report;
      if (response.status === 200) return report;
    } catch {
      // The site is not up yet, or answered something else than a report: ask again.
    }
    await deps.sleep(POLL_MS);
  }
  return last;
}

/**
 * What `wait-healthy` prints when `seconds` passed with no 200: each failing part of the last
 * report, or `no answer` when none was read or the answer was not a report with a failing part.
 */
export function unhealthyMessage(report: unknown, seconds: number): string {
  const parts = (report as { parts?: unknown } | null)?.parts;
  const failing = Array.isArray(parts)
    ? (parts as HealthPart[]).filter((p) => p?.ok === false).map((p) => `${p.name} (${p.detail})`)
    : [];
  return `not healthy after ${seconds} s: ${failing.length > 0 ? failing.join(', ') : 'no answer'}`;
}
