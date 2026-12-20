import type { SimLog, World } from '../../src/sim/world';

// The lines of the site as RFC 5424 syslog, the way rsyslog on the management host forwards them.

const FACILITY_KERNEL = 0;
const FACILITY_DAEMON = 3;
const SEVERITY = { info: 6, warning: 4, error: 3 } as const;

// The line the packs' APIs write, as `daemon.info` from the management host.
const AUDIT_PRIORITY = FACILITY_DAEMON * 8 + SEVERITY.info;
const AUDIT_HOST = 'mg1';

function message(priority: number, ts: number, host: string, app: string, text: string): string {
  return `<${priority}>1 ${new Date(ts).toISOString()} ${host} ${app} - - - ${text}`;
}

/** The syslog message of a line a host logs: `kern` for the kernel, `daemon` for any other unit. */
export function hostMessage(log: SimLog): string {
  const facility = log.unit === 'kernel' ? FACILITY_KERNEL : FACILITY_DAEMON;
  return message(facility * 8 + SEVERITY[log.level], log.ts, log.host, log.unit, log.text);
}

/** The syslog message of a line a pack prints to its journal, from the management host. */
export function auditMessage(entry: World['journal'][number]): string {
  return message(
    AUDIT_PRIORITY,
    entry.ts,
    AUDIT_HOST,
    `bluebanquise-${entry.pack}-api`,
    entry.line
  );
}

/**
 * The octet-counted frame of a message, as the loki role's rsyslog sends it: the count of bytes of
 * the message and its line feed, a space, the message, the line feed.
 */
export function frame(text: string): string {
  const body = `${text}\n`;
  return `${Buffer.byteLength(body)} ${body}`;
}
