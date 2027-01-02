import { createElement } from 'react';
import { createSimulatorSource } from '../sim';
import { ACCOUNTS, PASSWORD } from '../sim/accounts';
import { PORTRAITS } from '../sim/portraits';
import { DemoGate } from './DemoGate';
import { OPTIONAL_TOOLS } from './mode';
import type { Gate, Started } from './started';

/**
 * The demo: the simulator and its Director, behind a login page when it `hasLogin`. Only main.tsx
 * loads it, and never on a live site.
 */
export function startDemo(hasLogin: boolean): Started {
  const source = createSimulatorSource();
  const { director } = source;
  const DemoLoginGate: Gate = ({ children }) =>
    createElement(DemoGate, {
      source,
      director,
      accounts: ACCOUNTS,
      portraits: PORTRAITS,
      password: PASSWORD,
      children,
    });
  return {
    source,
    director,
    session: null,
    gate: hasLogin ? DemoLoginGate : null,
    logOut: null,
    tools: new Set(OPTIONAL_TOOLS),
    portraits: PORTRAITS,
  };
}
