// The probes of a return: BBUI asks for one of each node, and follows its job until it ends.
import type { PackJob } from '../../src/data/wire';
import type { BackRun, Proof } from './back';
import { refusalOf, type Calls, type Written } from './calls';
import { AT_ONCE, groupsOf, type Nodes } from './nodes';
import type { Answer, PackClient } from './packs';
import { silentOf, type Silent } from './silent';
import { hostPath } from './supervision';
import { fail, followJob, lose, putBehind } from './under';

/** How long a probe may take, and how old a pass may be when it lets its node come back, ms. */
export const PROBE_MS = 15 * 60_000;
const TOO_LONG = `its probe did not end in ${PROBE_MS / 60_000} minutes`;

type Deps = {
  packs: PackClient;
  calls: Pick<Calls, 'mayGoOn' | 'sendEach' | 'unheard'>;
  /** The time of day, ms. */
  now(): number;
  keep(run: BackRun, hosts: readonly string[]): Promise<void>;
};

const isJob = (body: PackJob | null): body is PackJob =>
  typeof body?.started === 'number' && (body.ended === null || typeof body.ended === 'number');

export function createProbes({ packs, calls, now, keep }: Deps) {
  /** The answer to the call for the probe of a host. One that takes it and names no job is none. */
  async function ask(host: string): Promise<Answer<{ job: string }>> {
    const path = `${hostPath(host)}/probe`;
    const answer = await packs.send<{ job: string }>('POST', 'supervision', path, {});
    if ('silent' in answer || answer.status >= 400) return answer;
    return typeof answer.body?.job === 'string' ? answer : { silent: '' };
  }

  /** Asks for the probe of a host. Gives why it has no outcome, or null. */
  async function sendProbe({ step }: BackRun, host: string): Promise<string | null> {
    const answer = await ask(host);
    if ('silent' in answer) return calls.unheard(step, 'supervision', [host], answer.silent);
    if (answer.status >= 400) {
      fail(step, host, refusalOf(answer, host));
      return null;
    }
    step.asked.set(host, now());
    followJob(step, host, answer.body.job);
    return null;
  }

  /** The probe of a host has ended: what its pass says is to be read. */
  function ended({ step }: BackRun, host: string, proof: Proof): void {
    step.jobs.delete(host);
    step.proofs.set(host, proof);
    step.open.set(host, 'its probe has ended');
  }

  /**
   * The pack has dropped the job of a host: any pass since the call is as good. When another server
   * made the call, nobody knows which pass that is.
   */
  function dropped(run: BackRun, host: string, job: string): void {
    const { asked, before } = run.step;
    const [askedAt, last] = [asked.get(host), before.get(host)];
    if (askedAt !== undefined && last !== undefined) {
      ended(run, host, { job, from: last + 1, endedAt: askedAt });
      return;
    }
    again(run, host);
  }

  /** The host is probed again: the probe that another server asked for tells nothing here. */
  function again({ step }: BackRun, host: string): void {
    step.jobs.delete(host);
    step.open.set(host, 'its probe ended while BBUI was down');
  }

  /** What the job of a host says: its probe goes on, has ended, or takes too long. */
  function judge(run: BackRun, host: string, job: string, said: PackJob): void {
    const { step } = run;
    const startedAt = said.started * 1000;
    // Another server may have asked for it. It counts from here then, if it still runs: the clock of
    // the pack is another one. If it does not, nobody knows how old its pass is.
    const askedAt = step.asked.get(host) ?? now();
    if (said.ended !== null) {
      if (!step.asked.has(host)) {
        again(run, host);
        return;
      }
      const endedAt = Math.min(now(), askedAt + said.ended * 1000 - startedAt);
      ended(run, host, { job, from: startedAt, endedAt });
      return;
    }
    step.asked.set(host, askedAt);
    step.jobs.delete(host);
    if (now() - askedAt > PROBE_MS) fail(step, host, TOO_LONG);
    // Behind the others, which are asked first at the next tick.
    else step.jobs.set(host, job);
  }

  return {
    /**
     * Asks the probes under way how they end. Gives the silence of the pack, null when it answers, and
     * the hosts whose job it did not answer for, then those whose job it did.
     */
    async follow(
      run: BackRun
    ): Promise<{ silence: Silent | null; mute: Set<string>; heard: string[] }> {
      const { step } = run;
      const mute = new Set<string>();
      const heard: string[] = [];
      let silence: Silent | null = null;
      for (const group of groupsOf([...step.jobs], AT_ONCE)) {
        if (!calls.mayGoOn(run)) break;
        const answers = await Promise.all(
          group.map(([, job]) =>
            packs.get<PackJob | null>('supervision', `api/jobs/${encodeURIComponent(job)}`)
          )
        );
        for (const [i, [host, job]] of group.entries()) {
          const answer = answers[i]!;
          if ('silent' in answer || (answer.status !== 404 && !isJob(answer.body))) {
            silence = silentOf('supervision', 'silent' in answer ? answer.silent : '');
            mute.add(host);
            // Behind the others, or a few of them would hide the rest.
            step.jobs.delete(host);
            step.jobs.set(host, job);
            continue;
          }
          heard.push(host);
          if (isJob(answer.body)) judge(run, host, job, answer.body);
          else dropped(run, host, job);
        }
        await keep(
          run,
          group.map(([host]) => host).filter((host) => step.failed.has(host))
        );
        if (group.every(([host]) => mute.has(host))) break;
      }
      return { silence, mute, heard };
    },

    /** Asks for the probes of these hosts. One with no answer is asked for again: it changes nothing. */
    async send(
      run: BackRun,
      targets: string[],
      { passOf }: Pick<Nodes, 'passOf'>,
      written: Written
    ): Promise<void> {
      const { step } = run;
      for (const host of targets) step.before.set(host, passOf(host)?.startedAt ?? 0);
      await calls.sendEach(run, targets, (host) => sendProbe(run, host), written);
      for (const [host, call] of [...step.lost]) {
        lose(step, host, { ...call, isOver: true }, step.open.get(host)!);
        putBehind(step, host);
      }
    },

    /**
     * Asks for the probe of a witness, only to tell whether Supervision takes calls: nobody reads how
     * it ends.
     */
    async sendWitness(run: BackRun, witness: string, written: Written): Promise<void> {
      const { muteWitnesses } = run.step;
      const sendOne = async (host: string) => {
        const answer = await ask(host);
        if (!('silent' in answer)) return null;
        muteWitnesses.add(host);
        return answer.silent;
      };
      await calls.sendEach(run, [witness], sendOne, written);
    },
  };
}
