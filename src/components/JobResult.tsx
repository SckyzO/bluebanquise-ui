import { Badge } from '@sckyzo/cosmos-react';
import { CircleCheck, CircleX, RefreshCw } from 'lucide-react';
import type { ActionJob } from '../data/model';

/** Where a job is: its progress while it runs, then its result in words. */
export function JobResult({ job }: { job: ActionJob }) {
  if (job.state === 'running')
    return (
      <Badge intent="brand" icon={RefreshCw}>
        {job.done}/{job.hosts.length}
      </Badge>
    );
  return job.state === 'success' ? (
    <Badge intent="success" icon={CircleCheck}>
      Success
    </Badge>
  ) : (
    <Badge intent="danger" icon={CircleX}>
      Failed
    </Badge>
  );
}
