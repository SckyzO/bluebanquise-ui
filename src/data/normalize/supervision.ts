// Supervision events, probe configuration and last pass of a host.
import { SERVICES_CHECK } from '../hostServices';
import { checkLabel, PACK_SCRIPTS, type ProbeScripts, type ProbeTest } from '../checks';
import { runsOverSsh } from '../rules';
import type {
  ClusterEvent,
  GroupKind,
  HostDetail,
  ProbeConfig,
  ProbeGroup,
  Setting,
} from '../model';
import type {
  SupervisionEvents,
  SupervisionGroups,
  SupervisionHostConfig,
  SupervisionHostDetail,
  SupervisionProbeResult,
  SupervisionProbes,
  SupervisionSetting,
} from '../wire';

const KINDS = [
  'Error',
  'Action',
  'Acknowledge',
  'MaintenanceStart',
  'MaintenanceEnd',
  'Note',
] as const satisfies readonly ClusterEvent['kind'][];

export const byNewest = (a: { ts: number }, b: { ts: number }) => b.ts - a.ts;

/**
 * The events of every host, newest first. The id is the host and the number of the event, unique
 * in Supervision. A user event has `by`; the probe daemon's Error and Action events have none. A
 * kind that BBUI does not know becomes a note, whose text names it.
 */
export function fromSupervisionEvents(byHost: Record<string, SupervisionEvents>): ClusterEvent[] {
  const list: ClusterEvent[] = [];
  for (const [host, { events }] of Object.entries(byHost)) {
    for (const e of events) {
      const kind = KINDS.find((known) => known === e.kind);
      list.push({
        id: `supervision/${host}/${e.number}`,
        ts: Date.parse(e.time),
        host,
        src: 'supervision',
        kind: kind ?? 'Note',
        text: kind === undefined ? `${e.kind}: ${e.message}` : e.message,
        user: e.by ?? 'supervision',
      });
    }
  }
  return list.sort(byNewest);
}

/** `fn_`, `hw_` and `os_` are BlueBanquise's prefixes; anything else, `all` included, is custom. */
export function groupKind(name: string): GroupKind {
  if (name.startsWith('fn_')) return 'function';
  if (name.startsWith('hw_')) return 'hardware';
  if (name.startsWith('os_')) return 'os';
  return 'custom';
}

// No argument is null on the wire, a number may be a number: the model has text for both.
function argsText({
  value,
  group,
  overrides,
}: SupervisionSetting<string | number | null>): Setting<string> {
  return {
    value: String(value ?? ''),
    group,
    overrides: overrides.map((o) => ({ group: o.group, value: String(o.value ?? '') })),
  };
}

/** The configuration of a host, from `GET /webui/supervision/api/hosts/<host>/config`. */
export function fromSupervisionConfig(wire: SupervisionHostConfig): ProbeConfig {
  const ids = Object.keys(wire.probes).sort();
  return {
    groups: wire.groups.map(({ name, hosts }) => ({ name, kind: groupKind(name), hosts })),
    probes: ids.map((id) => ({ id, args: argsText(wire.probes[id]) })),
    gate: wire.drift_check.value || ids.some(runsOverSsh),
    driftCheck: wire.drift_check,
    onFail: wire.actions.on_fail ?? null,
    sshUser: wire.ssh_username,
  };
}

/** The block of each group, from `GET /webui/supervision/api/groups`, in the order written. */
export function fromSupervisionGroups(wire: SupervisionGroups): ProbeGroup[] {
  return wire.groups.map((group) => ({
    name: group.name,
    kind: groupKind(group.name),
    hosts: group.hosts,
    probes: Object.entries(group.probes).map(([id, args]) => ({ id, args: String(args ?? '') })),
    driftCheck: group.drift_check,
    onFail: group.actions.on_fail ?? null,
    sshUser: group.ssh_username,
  }));
}

/** In the folder of the probes, but it gathers facts for the drift check and is not one. */
export const NOT_A_PROBE = 'ssh_gather';

/** The scripts installed, from `GET /webui/supervision/api/probes`. */
export function fromSupervisionProbes({ test, probes }: SupervisionProbes): ProbeScripts {
  const scripts = probes
    .filter(({ name }) => name !== NOT_A_PROBE)
    .map(({ name, runs_on, usage }) => {
      // The line starts with the name of the script, which the page writes already.
      const args = (usage ?? '').trim();
      const own = args === name || args.startsWith(`${name} `) ? args.slice(name.length) : args;
      return {
        name,
        onHost: runs_on === 'host',
        usage: own.trim() || null,
        needsArgs: PACK_SCRIPTS.some((s) => s.name === name && s.needsArgs),
      };
    });
  return { test, scripts };
}

type Check = { id: string; args: string };

/** The SSH gate, the probes, then the drift check. */
const inOrder = (gate: boolean, probes: Check[], drift: boolean): Check[] => [
  ...(gate ? [{ id: 'ssh', args: '' }] : []),
  ...probes,
  ...(drift ? [{ id: 'drift', args: '' }] : []),
];

const checksOfConfig = ({ gate, probes, driftCheck }: ProbeConfig): Check[] =>
  inOrder(
    gate,
    probes.map(({ id, args }) => ({ id, args: args.value })),
    driftCheck.value
  );

/** What the pass ran: a host whose probes need no SSH has a null `ssh`. */
const checksOfPass = (pass: NonNullable<SupervisionHostDetail['probes']>): Check[] =>
  inOrder(
    pass.ssh !== null,
    Object.entries(pass.probes).map(([id, { args }]) => ({ id, args: String(args ?? '') })),
    pass.drift !== undefined
  );

/** The exit code of a probe that could not check, when the pack does not call it an error. */
const NOT_CHECKED = 3;

/** The result of one probe run alone, from the `result` of its job. */
export function fromProbeTest(result: SupervisionProbeResult): ProbeTest {
  const { error, exit_code: exitCode, duration, stdout, stderr } = result;
  return {
    // `error` first: today's pack calls any code but 0 a failure.
    ok: error ? false : exitCode === NOT_CHECKED ? null : true,
    exitCode,
    tookMs: Math.round(duration * 1000),
    output: [stdout, stderr]
      .map((text) => text.trimEnd())
      .filter(Boolean)
      .join('\n'),
  };
}

const SSH_FAILED = 'SSH connection to the host failed';

/** A time that the pack may not give, or not as a time. */
function timeOf(text: string | null): number | null {
  const time = Date.parse(text ?? '');
  return Number.isNaN(time) ? null : time;
}

/**
 * The Supervision part of a host page, from `GET /webui/supervision/api/hosts/<host>`. `config`
 * fixes the checks, their order and their arguments; the pack answers the last pass of each. The
 * SSH gate and the drift check have fields of their own. A failed gate gives its reason in the packs
 * of user_interface only: without one, it takes the words the pack writes on the probes it then
 * skips. A check the last pass did not run has not answered: its result is unknown. So is that of a
 * probe that could not check, which says why, and what it last found when the pack keeps it. With no
 * `config`, the checks are those the last pass ran, and there is none for a host never probed.
 */
export function fromSupervisionHost(
  detail: SupervisionHostDetail,
  config: ProbeConfig | null
): NonNullable<HostDetail['supervision']> {
  const pass = detail.probes;
  const { maintenance } = detail;
  const checks = config !== null ? checksOfConfig(config) : pass !== null ? checksOfPass(pass) : [];
  const services = pass?.probes[SERVICES_CHECK];
  return {
    config,
    ...(services && {
      services: {
        args: String(services.args ?? ''),
        ok: services.error ? false : services.exit_code === NOT_CHECKED ? null : true,
        output: `${services.stdout}\n${services.stderr}`,
      },
    }),
    lastProbe: detail.summary.last_probe === null ? null : Date.parse(detail.summary.last_probe),
    latched: detail.summary.latched,
    probes: checks.map(({ id, args }) => {
      const label = checkLabel(id);
      const unknown = { id, label, args, ok: null, notChecked: false, output: '' };
      if (pass === null) return unknown;
      const found =
        id === 'ssh'
          ? pass.ssh !== null && { error: !pass.ssh, output: pass.ssh_error || SSH_FAILED }
          : id === 'drift'
            ? pass.drift && {
                error: pass.drift.error,
                notCompared: pass.drift.error && pass.drift.findings.length === 0,
                output: [...pass.drift.findings, pass.drift.stderr].filter(Boolean).join('\n'),
              }
            : pass.probes[id] && {
                error: pass.probes[id].error,
                // `error` first: today's pack calls any code but 0 a failure.
                notChecked: !pass.probes[id].error && pass.probes[id].exit_code === NOT_CHECKED,
                last: pass.probes[id].last_checked ?? null,
                output: pass.probes[id].stderr || pass.probes[id].stdout,
              };
      if (!found) return unknown;
      if ('notChecked' in found && found.notChecked) {
        const { last, output } = found;
        return {
          ...unknown,
          notChecked: true,
          output,
          ...(last !== null && { lastChecked: { ok: !last.error, at: timeOf(last.time) } }),
        };
      }
      return {
        id,
        label,
        args,
        ok: !found.error,
        notChecked: false,
        output: found.error ? found.output : '',
        ...('notCompared' in found && found.notCompared && { notCompared: true as const }),
      };
    }),
    maintenance: maintenance.active
      ? {
          since: timeOf(maintenance.since),
          by: maintenance.by ?? '',
          reason: maintenance.reason ?? '',
        }
      : null,
  };
}
