import type { ComponentType, ReactNode } from 'react';
import type { DataSource } from '../data/source';
import type { Director } from '../sim/director';
import type { OptionalTool } from './mode';
import type { Portraits } from './portraits';
import type { Me, Session } from './session';

/** What stands before the app until someone logs in, and gives it who did and how they log out. */
export type Gate = ComponentType<{
  children: (account: Me, logOut: () => Promise<void>) => ReactNode;
}>;

/** What the page runs on: the simulator in the demo, the site's own sources in live mode. */
export type Started = {
  source: DataSource;
  /** The Director of the simulator; null on a live site. */
  director: Director | null;
  /** Who is logged in on a live site; null in the demo. */
  session: Session | null;
  /** The login page of the demo; null on a live site, and in a demo that opens without one. */
  gate: Gate | null;
  /**
   * Asks nothing more, and has the browser forget the login, once the writes under way have ended
   * or 5 s have passed. `confirmed` is whether the server confirmed it: if not, the browser may
   * have forgotten it or not. `saved` is false when a write of the reader may not have been saved.
   * null in the demo, whose gate logs out.
   */
  logOut: (() => Promise<{ confirmed: boolean; saved: boolean }>) | null;
  /** The optional tools the site has set up; both in the demo. */
  tools: ReadonlySet<OptionalTool>;
  /** The portraits of the demo's accounts; none on a live site. */
  portraits: Portraits;
};
