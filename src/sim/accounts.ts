import type { Identity } from '../data/source';

/** Who can log in to the demo: the people of its cluster, and one who only reads. */
export const ACCOUNTS: readonly Identity[] = [
  { user: 'jdoe', role: 'operator' },
  { user: 'alice', role: 'operator' },
  { user: 'mlefevre', role: 'admin' },
  { user: 'guest', role: 'viewer' },
];

/** The password of them all. It protects nothing: the login page shows it. */
export const PASSWORD = 'demo';
