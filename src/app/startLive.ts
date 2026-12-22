import { createLiveSource } from '../live';
import { openSession } from './session';
import type { Started } from './started';

/**
 * A live site: it starts once the server has said who is logged in, and `onFailure` is called at
 * each try that fails until then.
 */
export async function startLive(basePath: string, onFailure: () => void): Promise<Started> {
  const session = await openSession({ basePath, fetch, onFailure });
  return { source: createLiveSource(), director: null, session };
}
