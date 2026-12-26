// The faults of the real nodes, of their BMCs and of Slurm, their console logs, and the start of the
// three daemons that wait for the runner. Each node reads its folder of a shared volume: the stand-ins
// of node/bin/, the BMC (node/bmc.py) and Slurm's (image/slurm/lab-slurm) answer as healthy ones when
// there is nothing in it.
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { join } from 'node:path';
import { until } from './client.ts';

export type Fault = 'dmesg' | 'gpus' | 'stopped' | 'no-ssh' | 'bmc' | 'slurm';

const FOLDER = '/faults';
const START_MS = 60_000;

/** `folder` is the volume, /faults by default. */
export function setFault(host: string, fault: Fault, text: string, folder = FOLDER): void {
  mkdirSync(join(folder, host), { recursive: true });
  writeFileSync(join(folder, host, fault), `${text}\n`);
}

export function clearFaults(host: string, folder = FOLDER): void {
  rmSync(join(folder, host), { recursive: true, force: true });
}

/** Where the pack reads the log of a host: /var/log/conman is a link to the folder. */
const consoleOf = (host: string, folder: string) => join(folder, 'console', `${host}.log`);

/**
 * Writes the console log of a host as conmand, which does not run here, does: its notes, then lines
 * with the date in front. It ends with a prompt still open.
 */
export function openConsole(host: string, folder = FOLDER): void {
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const lines = [
    '',
    `<ConMan> Console [${host}] log opened at ${now} UTC.`,
    '',
    `<ConMan> Console [${host}] connected to "ssh.exp" (pid 1106).`,
    `${now} Rocky Linux 9.6`,
    `${now} ${host} login: `,
  ];
  writeFileSync(consoleOf(host, folder), lines.join('\r\n'));
}

export function addToConsole(host: string, text: string, folder = FOLDER): void {
  appendFileSync(consoleOf(host, folder), text);
}

/** Whether the node sends the first line of an SSH server. */
export function sshAnswers(host: string, port = 22): Promise<boolean> {
  return new Promise((done) => {
    const socket = connect({ host, port });
    const end = (answers: boolean) => {
      socket.destroy();
      done(answers);
    };
    socket.setTimeout(2000, () => end(false));
    socket.once('error', () => end(false));
    socket.once('close', () => end(false));
    socket.once('data', (data) => end(data.toString().startsWith('SSH-')));
  });
}

/**
 * Waits for every node, writes start-probes, then waits until each host was probed. The probe
 * daemon latches an error on a node that does not answer yet, and every later case would be wrong.
 */
export async function startProbes({
  nodes,
  probed,
  folder = FOLDER,
}: {
  nodes: { host: string; port?: number }[];
  probed: (host: string) => Promise<boolean>;
  folder?: string;
}): Promise<void> {
  for (const { host, port } of nodes) {
    await until(`${host} on SSH`, () => sshAnswers(host, port), START_MS);
  }
  writeFileSync(join(folder, 'start-probes'), '');
  for (const { host } of nodes) {
    await until(`the first probe of ${host}`, () => probed(host), START_MS);
  }
}

/** Lets Operation's worker start. It then reads every power state, and does the jobs asked for. */
export function startWorker(folder = FOLDER): void {
  writeFileSync(join(folder, 'start-worker'), '');
}

/** Lets Slurm's worker start. It then reads every node, and does the jobs asked for. */
export function startSlurm(folder = FOLDER): void {
  writeFileSync(join(folder, 'start-slurm'), '');
}

/** The Slurm controller holds each command, or does not answer. null puts it back. */
export function setController(state: 'slow' | 'dead' | null, folder = FOLDER): void {
  const file = join(folder, 'slurm-ctld');
  if (state === null) rmSync(file, { force: true });
  else writeFileSync(file, `${state}\n`);
}
