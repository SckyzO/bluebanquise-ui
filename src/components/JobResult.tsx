import { Badge } from '@sckyzo/cosmos-react';
import { CircleCheck, CircleX, RefreshCw } from 'lucide-react';
import { jobTitle } from '../data/actionNames';
import { failedHosts, hasNoResult } from '../data/jobResult';
import type { ActionJob } from '../data/model';

/**
 * Where a job is: its progress while it runs, then its result in words. That of a job that failed
 * says how many nodes did, and is a button: `onOpen` gets it, to give it the focus back.
 */
export function JobResult({
  job,
  onOpen,
}: {
  job: ActionJob;
  onOpen(job: ActionJob, opener: HTMLElement): void;
}) {
  if (job.state === 'running')
    return (
      <Badge intent="brand" icon={RefreshCw}>
        {job.done}/{job.hosts.length}
      </Badge>
    );
  if (job.state === 'success')
    return (
      <Badge intent="success" icon={CircleCheck}>
        Success
      </Badge>
    );
  const text =
    job.hosts.length === 1 || hasNoResult(job) ? 'Failed' : `${failedHosts(job).length} failed`;
  return (
    <button
      type="button"
      aria-label={`${text}, open the result of ${jobTitle(job)}`}
      aria-haspopup="dialog"
      className="focus-visible:focus-indicator cursor-pointer rounded-full underline-offset-2 hover:underline"
      onClick={(e) => onOpen(job, e.currentTarget)}
    >
      <Badge intent="danger" icon={CircleX} className="whitespace-nowrap">
        {text}
      </Badge>
    </button>
  );
}
