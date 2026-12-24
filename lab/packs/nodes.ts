// The faults of the real nodes and of their BMCs. Each node reads its folder of a shared volume: the
// stand-ins of node/bin/ and the BMC (node/bmc.py) answer as healthy ones when there is nothing in it.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { join } from 'node:path';
import { until } from './client.ts';

export type Fault = 'dmesg' | 'gpus' | 'stopped' | 'no-ssh' | 'bmc';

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
