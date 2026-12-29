// AUDIT lines of the pack APIs, read from Loki.
import type { ClusterEvent } from '../model';
import { expandBounded, NodesetError } from '../nodeset';
import type { LokiQueryResponse } from '../wire';
import { lineText, streamKey } from './loki';
import { byNewest } from './supervision';

// A value quoted as JSON (webui_auth.audit): quotes and backslashes are escaped inside.
const QUOTED = String.raw`("(?:[^"\\]|\\.)*")`;
const AUDIT_LINE = new RegExp(
  `^AUDIT user=${QUOTED} pack=${QUOTED} action=${QUOTED} hosts=${QUOTED} result=${QUOTED} job=${QUOTED} message=${QUOTED}$`
);
// The job that a pack started, at the start of its message only: the rest is what someone typed.
const JOB_ID =
  /^(?:Job|Probe requested, job) ([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?![\w-])/;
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

type Stream = LokiQueryResponse['data']['result'][number];

const isSame = (a: ReadonlySet<string>, b: ReadonlySet<string>) =>
  a.size === b.size && [...a].every((name) => b.has(name));

/**
 * What was read of each stream, for these hosts of the site: a live site gives the same objects at
 * each read, for as long as it keeps the lines.
 */
let kept = {
  known: new Set() as ReadonlySet<string>,
  events: new WeakMap<Stream, ClusterEvent[]>(),
};

/** The names in the node set of a line; none for a text that is not one. */
function namesOf(hosts: string): string[] {
  try {
    return expandBounded(hosts);
  } catch (e) {
    // The `hosts` of a refused request is not always a node set.
    if (!(e instanceof NodesetError)) throw e;
    return [];
  }
}

function eventsOf({ stream, values }: Stream, known: ReadonlySet<string>): ClusterEvent[] {
  const key = streamKey(stream);
  return values.flatMap(([ns, raw]) => {
    const audit = /^\d+$/.test(ns) ? parseAudit(lineText(raw)) : null;
    if (audit === null) return [];
    const names = namesOf(audit.hosts);
    const [first = null] = names;
    const accepted = audit.result === 'ok';
    return {
      id: `audit/${key}|${ns}|${raw}`,
      ts: Number(BigInt(ns) / 1_000_000n),
      host: names.every((name) => name === first) ? first : null,
      src: audit.pack as ClusterEvent['src'],
      kind: 'AUDIT',
      text: `${audit.action}${accepted ? '' : ` ${audit.result}`}: ${audit.message}`,
      user: audit.user,
      audit: {
        action: audit.action,
        accepted,
        hosts: [...new Set(names.filter((name) => known.has(name)))],
        message: audit.message,
        jobId: JOB_ID.exec(audit.message)?.[1] ?? null,
      },
    };
  });
}

/**
 * The AUDIT lines of the pack APIs, as events, newest first. A line that is not a valid AUDIT line
 * is skipped. The event is on a host when the action was on one host, and its `audit` names those
 * of `known`, the hosts of the site: the line comes from outside BBUI, so its node set is bounded
 * and checked. The id is the stream, the time and the raw line, as for `fromLoki`.
 */
export function fromAudit(r: LokiQueryResponse, known: ReadonlySet<string>): ClusterEvent[] {
  if (!isSame(kept.known, known)) kept = { known, events: new WeakMap() };
  const { events } = kept;
  return r.data.result
    .flatMap((stream) => {
      const read = events.get(stream) ?? eventsOf(stream, known);
      events.set(stream, read);
      return read;
    })
    .sort(byNewest);
}
