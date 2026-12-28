// AUDIT lines of the pack APIs, read from Loki.
import type { ClusterEvent } from '../model';
import { expand, NodesetError } from '../nodeset';
import type { LokiQueryResponse } from '../wire';
import { lineText, streamKey } from './loki';
import { byNewest } from './supervision';

// A value quoted as JSON (webui_auth.audit): quotes and backslashes are escaped inside.
const QUOTED = String.raw`("(?:[^"\\]|\\.)*")`;
const AUDIT_LINE = new RegExp(
  `^AUDIT user=${QUOTED} pack=${QUOTED} action=${QUOTED} hosts=${QUOTED} result=${QUOTED} job=${QUOTED} message=${QUOTED}$`
);
const AUDIT_PACKS: readonly string[] = ['supervision', 'operation', 'slurm'];

// The fields of an AUDIT line, or null for a line that is not one (cut at 8000 characters, another
// format, a value that is not valid JSON).
function parseAudit(line: string) {
  const match = AUDIT_LINE.exec(line);
  if (match === null) return null;
  let fields: string[];
  try {
    fields = match.slice(1).map((quoted) => JSON.parse(quoted) as string);
  } catch (e) {
    if (e instanceof SyntaxError) return null;
    throw e;
  }
  const [user, pack, action, hosts, result, , message] = fields;
  return AUDIT_PACKS.includes(pack) ? { user, pack, action, hosts, result, message } : null;
}

/**
 * The AUDIT lines of the pack APIs, as events, newest first. A line that is not a valid AUDIT line
 * is skipped. The event is on a host when the action was on one host. The id is the stream, the
 * time and the raw line, as for `fromLoki`.
 */
export function fromAudit(r: LokiQueryResponse): ClusterEvent[] {
  const list: ClusterEvent[] = [];
  for (const { stream, values } of r.data.result) {
    const key = streamKey(stream);
    for (const [ns, raw] of values) {
      const audit = /^\d+$/.test(ns) ? parseAudit(lineText(raw)) : null;
      if (audit === null) continue;
      let hosts: string[] = [];
      try {
        hosts = expand(audit.hosts);
      } catch (e) {
        // `hosts` of a refused request is not always a node set: the event has no host then.
        if (!(e instanceof NodesetError)) throw e;
      }
      list.push({
        id: `audit/${key}|${ns}|${raw}`,
        ts: Number(BigInt(ns) / 1_000_000n),
        host: hosts.length === 1 ? hosts[0] : null,
        src: audit.pack as ClusterEvent['src'],
        kind: 'AUDIT',
        text: `${audit.action}${audit.result === 'ok' ? '' : ` ${audit.result}`}: ${audit.message}`,
        user: audit.user,
        audit: { action: audit.action, accepted: audit.result === 'ok', hosts },
      });
    }
  }
  return list.sort(byNewest);
}
