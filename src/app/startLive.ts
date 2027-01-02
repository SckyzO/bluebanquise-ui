import type { Blockage } from './blockage';
import type { Config } from '../config';
import { createLiveSource } from '../live';
import { createBbuiWatch } from '../live/bbui';
import { browserClock, createServerClock } from '../live/clock';
import { createHttp } from '../live/http';
import { createWrites, type HttpWithWrites } from '../live/writes';
import { hiddenTab } from './hidden';
import { createLastingFetch } from './lastingFetch';
import { sendLogOut } from './logOut';
import { readPlans, readTools } from './mode';
import { openSession } from './session';
import type { Started } from './started';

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
  const time = createServerClock(browserClock);
  // The first answer of BBUI sets the time: the questions that follow it all at once carry it.
  const fetchMe: typeof globalThis.fetch = async (...args) => {
    const response = await fetch(...args);
    time.heard(response.headers.get('date'));
    return response;
  };
  const session = await openSession({ basePath, fetch: fetchMe, onFailure, hidden: hiddenTab });
  const bbui = createBbuiWatch({ clock: browserClock, now: time.now });
  const httpThrough = (sender: typeof globalThis.fetch) =>
    createHttp({
      fetch: sender,
      clock: browserClock,
      basePath,
      heard: time.heard,
      bbui,
      login: session,
    });
  // Not the lasting one, which would cut them with the reads.
  const { send } = httpThrough(globalThis.fetch);
  const writes = createWrites({ send, clock: browserClock });
  const http: HttpWithWrites = { ...httpThrough(fetch), writes };
  const tools = readTools(document);
  // The reads and the writes end first: one sent after the browser has forgotten the login would
  // open its login window, and the late answer to an earlier one could have it keep the login.
  const logOut = async () => {
    end();
    const ending = writes.end();
    // With nothing to wait for, the request leaves in the turn of the click.
    if (ending) await ending;
    const confirmed = await sendLogOut(basePath);
    // Asked last: the app stays until then, and the reader may have tried one more.
    return { confirmed, saved: writes.allSaved() };
  };
  return {
    source: createLiveSource({
      basePath,
      config: await config(),
      session,
      http,
      bbui,
      clock: browserClock,
      now: time.now,
      hidden: hiddenTab,
      tools,
      plans: readPlans(document),
    }),
    director: null,
    session,
    gate: null,
    logOut,
    tools,
    portraits: new Map(),
  };
}
