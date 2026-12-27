import type { DataSource } from '../data/source';
import type { Director } from '../sim/director';
import type { OptionalTool } from './mode';
import type { Session } from './session';
import type { SitePart } from './site';

/** What the page runs on: the simulator in the demo, the site's own sources in live mode. */
export type Started = {
  source: DataSource;
  /** The Director of the simulator; null on a live site. */
  director: Director | null;
  /** Who is logged in; null in the demo, which has no login. */
  session: Session | null;
  /**
   * Asks nothing more, and has the browser forget the login, once the writes under way have ended
   * or 5 s have passed. `confirmed` is whether the server confirmed it: if not, the browser may
   * have forgotten it or not. `saved` is false when a write of the reader may not have been saved.
   * null in the demo.
   */
  logOut: (() => Promise<{ confirmed: boolean; saved: boolean }>) | null;
  /** The parts with no code yet on a live site; none in the demo. */
  missing: readonly SitePart[];
  /** The optional tools the site has set up; both in the demo. */
  tools: ReadonlySet<OptionalTool>;
};
