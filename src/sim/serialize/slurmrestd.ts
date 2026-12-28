// slurmrestd: the running and pending jobs.
import { fold } from '../../data/nodeset';
import type { SlurmrestdJobs } from '../../data/wire';
import { beginTime } from '../slurm';
import type { World } from '../world';
import { seconds } from './common';

const noVal = (n: number) => ({ set: true, infinite: false, number: n });

export function slurmrestdJobs(w: World): SlurmrestdJobs {
  const running = [...w.running.values()].map((j) => ({
    job_id: j.id,
    name: j.name,
    user_name: j.user,
    account: j.account,
    partition: j.partition,
    nodes: fold(j.nodes),
    cpus: noVal(j.cpus),
    job_state: ['RUNNING'],
    start_time: noVal(seconds(j.start)),
    submit_time: noVal(seconds(j.submit)),
    state_reason: 'None',
  }));
  const pending = w.pending.map((j) => {
    const begin = beginTime(w, j);
    return {
      job_id: j.id,
      name: j.name,
      user_name: j.user,
      account: j.account,
      partition: j.partition,
      nodes: '',
      cpus: noVal(j.nodeCount * j.perNode),
      job_state: ['PENDING'],
      // Slurm gives a begin time to come as the start expected.
      start_time: noVal(begin === null ? 0 : seconds(begin)),
      submit_time: noVal(seconds(j.submit)),
      state_reason: begin === null ? j.reason : 'BeginTime',
    };
  });
  return { jobs: [...running, ...pending] };
}
