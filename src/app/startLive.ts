import { createLiveSource } from '../live';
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
 */
export async function startLive(basePath: string, onFailure: () => void): Promise<Started> {
  const session = await openSession({ basePath, fetch, onFailure, hidden: hiddenTab });
  return {
    source: createLiveSource(),
    director: null,
    session,
    missing: MISSING,
    tools: readTools(document),
  };
}
