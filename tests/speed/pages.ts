// The pages that are measured, and what says that each has its data.

/** `shows` is a selector that nothing on the page matches before its data has come. */
export type PageOf = { name: string; path: string; shows: string };

export const OVERVIEW: PageOf = {
  name: 'Overview',
  path: '',
  shows: 'table[aria-label="What needs someone"] tbody tr a',
};
const HOSTS: PageOf = {
  name: 'Hosts',
  path: 'hosts',
  shows: 'table[aria-label="Hosts"] tbody tr a',
};
const OPERATIONS: PageOf = {
  name: 'Operations',
  path: 'operations',
  shows: 'table[aria-label="Items"] tbody tr button',
};
const SLURM: PageOf = {
  name: 'Slurm',
  path: 'slurm',
  shows: 'table[aria-label="Partitions by node state"] tbody tr',
};

export const LOADED: readonly PageOf[] = [
  OVERVIEW,
  HOSTS,
  { name: 'A host', path: 'hosts/g001', shows: 'ul[aria-label="Checks"] li' },
  { name: 'Alerts', path: 'alerts', shows: '[data-group]' },
  OPERATIONS,
  SLURM,
  { name: 'Logs', path: 'logs', shows: '[role="log"][aria-label="Host logs"] [data-index]' },
];

export const REFRESHED: readonly PageOf[] = [OVERVIEW, HOSTS, OPERATIONS, SLURM];
