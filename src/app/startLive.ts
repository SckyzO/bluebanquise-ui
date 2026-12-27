import type { Blockage } from './blockage';
import type { Config } from '../config';
import { createLiveSource } from '../live';
import { browserClock, createServerClock } from '../live/clock';
import { createHttp } from '../live/http';
import { hiddenTab } from './hidden';
import { createLastingFetch } from './lastingFetch';
import { sendLogOut } from './logOut';
import { readTools } from './mode';
import { openSession } from './session';
import type { SitePart } from './site';
import type { Started } from './started';

// A part leaves the list with the code that reads it.
const MISSING: readonly SitePart[] = ['loki', 'slurmrestd'];

/**
 * A live site: it starts once the server has said who is logged in, and `onFailure` is called at
 * each try that fails until then. It rejects with `LoginRefused` when the server refuses the login.
 * `config` is asked for after that, and gives the answer the source is made with.
 */
export async function startLive(
  basePath: string,
  config: () => Promise<Config>,
  onFailure: (blocked?: Blockage) => void
): Promise<Started> {
  const { fetch, end } = createLastingFetch(globalThis.fetch);
  const session = await openSession({ basePath, fetch, onFailure, hidden: hiddenTab });
  const time = createServerClock(browserClock);
  // The reads end first: one sent after the browser has forgotten the login would open its login
  // window, and the late answer to an earlier one could have it keep the login.
  const logOut = () => {
    end();
    return sendLogOut(basePath);
  };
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
    logOut,
    missing: MISSING,
    tools: readTools(document),
  };
}
