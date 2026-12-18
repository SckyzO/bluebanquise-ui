// The AUDIT line of the BlueBanquise packs, as `webui_auth.audit` writes it. It imports nothing:
// the browser bundle reaches it through src/sim/jobs.ts, so it stays free of Node and of the rest
// of server/.

export type AuditResult = 'ok' | 'failed' | 'refused';

export interface AuditFields {
  user: string;
  pack: string;
  /** `maintenance.start`, `acknowledge`, `POST /api/power`… */
  action: string;
  /** Already folded into a nodeset. */
  hosts: string;
  result: AuditResult;
  /** The X-BlueBanquise-Job header of the request; empty when there is none. */
  job: string;
  message: string;
}

/** The longest line the packs write: the rest is cut. */
export const MAX_AUDIT_LINE = 8000;

// A value quoted as Python's json.dumps writes it with ensure_ascii: ASCII stays readable, DEL and
// everything above is escaped as code units, so no text can write a fake second line.
const quote = (value: string) =>
  JSON.stringify(value).replace(
    /[\u007f-\uffff]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`
  );

export function auditLine(f: AuditFields): string {
  const line = `AUDIT ${[
    `user=${quote(f.user)}`,
    `pack=${quote(f.pack)}`,
    `action=${quote(f.action)}`,
    `hosts=${quote(f.hosts)}`,
    `result=${quote(f.result)}`,
    `job=${quote(f.job)}`,
    `message=${quote(f.message)}`,
  ].join(' ')}`;
  return line.length > MAX_AUDIT_LINE ? `${line.slice(0, MAX_AUDIT_LINE)}... (cut)` : line;
}
