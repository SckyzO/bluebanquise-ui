import type { Config } from '../config';
import { createLiveSource } from '../live';
import { browserClock, createServerClock } from '../live/clock';
import { createHttp } from '../live/http';
import { hiddenTab } from './hidden';
import { readTools } from './mode';
import { openSession } from './session';
import type { SitePart } from './site';
import type { Started } from './started';

// A part leaves the list with the code that reads it.
const MISSING: readonly SitePart[] = [
  'alertmanager',
  'prometheus',
  'supervision',
  'operation',
  'slurm',
  'loki',
  'slurmrestd',
  'settings',
];

/**
 * A live site: it starts once the server has said who is logged in, and `onFailure` is called at
 * each try that fails until then. It rejects with `LoginRefused` when the server refuses the login.
 * `config` is asked for after that, and gives the answer the source is made with.
 */
export async function startLive(
  basePath: string,
  config: () => Promise<Config>,
  onFailure: () => void
): Promise<Started> {
  const session = await openSession({ basePath, fetch, onFailure, hidden: hiddenTab });
  const time = createServerClock(browserClock);
  return {
    source: createLiveSource({
      basePath,
      config: await config(),
      session,
      http: createHttp({ fetch, clock: browserClock, basePath, heard: time.heard, login: session }),
      clock: browserClock,
      now: time.now,
      hidden: hiddenTab,
    }),
    director: null,
    session,
    missing: MISSING,
    tools: readTools(document),
  };
}
