/** The id of a job, in mono as a host name is: in the toasts, the bell and the Slurm job tables. */
export function JobId({ id }: { id: string | number }) {
  return <span className="font-mono">{id}</span>;
}

// The characters a Job column shows, as a short git hash: a pack's uuid takes two lines of the
// column at 1440 px, and five at 1024.
const SHOWN = 8;

/**
 * The id of a pack job in the Job column of a table: its first 8 characters and "…", on one line.
 * The whole id is in the title, for the mouse, and in visually hidden text, for a screen reader.
 */
export function ShortJobId({ id }: { id: string }) {
  return (
    <span className="cursor-help font-mono" title={id}>
      <span aria-hidden="true">{`${id.slice(0, SHOWN)}…`}</span>
      <span className="sr-only">{id}</span>
    </span>
  );
}
