// What the runner saw, as ask.ts writes it and report.ts reads it.

/** `cluster` is the federator. */
export type Pack = 'cluster' | 'supervision' | 'operation' | 'slurm';

/** The real packs, or the lab's imitation. */
export type Side = 'real' | 'lab';

/** What a thing seen is: an HTTP answer, the end of a job, a host's new events, its exporter series, or the AUDIT lines of a case. */
export type Part = 'answer' | 'job' | 'events' | 'series' | 'audit';

/** One thing a side gave in one case. */
export interface Seen {
  /** `<situation>/<case>`, the same on both sides. */
  case: string;
  part: Part;
  /** The case's host on this side. */
  host: string;
  /** Of an `answer`. */
  status?: number;
  headers?: Record<string, string>;
  /** JSON, or the text of a page. */
  body: unknown;
}

/** Everything one pack gave on one side. */
export interface Run {
  pack: Pack;
  side: Side;
  seen: Seen[];
  /** Why it stopped early. */
  failure: string | null;
}
