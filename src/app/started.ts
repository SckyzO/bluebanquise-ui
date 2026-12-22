import type { DataSource } from '../data/source';
import type { Director } from '../sim/director';
import type { Session } from './session';

/** What the page runs on: the simulator in the demo, the site's own sources in live mode. */
export type Started = {
  source: DataSource;
  /** The Director of the simulator; null on a live site. */
  director: Director | null;
  /** Who is logged in; null in the demo, which has no login. */
  session: Session | null;
};
