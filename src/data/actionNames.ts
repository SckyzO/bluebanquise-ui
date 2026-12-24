import type { ActionJob } from './model';

export const PACK_NAMES: Record<ActionJob['pack'], string> = {
  supervision: 'Supervision',
  operation: 'Operation',
  slurm: 'Slurm',
};

// The name of each action, by pack and by the action as the pack writes it on the wire.
const NAMES: Record<ActionJob['pack'], Record<string, string>> = {
  supervision: {
    probe: 'Probe now',
    acknowledge: 'Acknowledge error',
    'maintenance start': 'Start maintenance',
    'maintenance stop': 'End maintenance',
  },
  slurm: { drain: 'Drain', resume: 'Resume' },
  operation: {
    'power on': 'Power on',
    'power off': 'Power off',
    'power reset': 'Power reset',
    'boot pxe': 'Next boot: network (PXE)',
    'boot disk': 'Next boot: disk',
    'boot bios': 'Next boot: BIOS setup',
  },
};

/** The take-out's drain is filed under this name, not under "Drain": a take-out is a maintenance. */
export const TAKE_OUT_OF_PRODUCTION = 'Take out of production';

/** Alertmanager's actions, as the journal records them, whoever sends them: a user or the store. */
export const SILENCE = 'Silence';
export const EXPIRE_SILENCE = 'Expire silence';

/** The one name of an action, everywhere. An action it does not know is returned as written. */
export function actionName(pack: ActionJob['pack'], action: string): string {
  return NAMES[pack][action] ?? action;
}

/**
 * The journal's name for the hosts of a batched action that were never sent: "Power reset not
 * sent". The action's entry, written with the first batch, named every host.
 */
export const notSentName = (name: string) => `${name} not sent`;

const RECORDED = [
  ...Object.values(NAMES).flatMap((names) => Object.values(names)),
  TAKE_OUT_OF_PRODUCTION,
  SILENCE,
  EXPIRE_SILENCE,
];
const OWN_NAMES: ReadonlySet<string> = new Set([...RECORDED, ...RECORDED.map(notSentName)]);

/**
 * Whether BBUI itself records an action under this name. A script may record any other, which is
 * then free text: a viewer does not read it.
 */
export const isOwnActionName = (name: string): boolean => OWN_NAMES.has(name);

/** "Supervision: Acknowledge error". */
export function jobTitle(job: Pick<ActionJob, 'pack' | 'action'>): string {
  return `${PACK_NAMES[job.pack]}: ${actionName(job.pack, job.action)}`;
}
