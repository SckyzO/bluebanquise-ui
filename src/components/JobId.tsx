/** The id of a job, in mono as a host name is: one form in the tables, the toasts and the bell. */
export function JobId({ id }: { id: string | number }) {
  return <span className="font-mono">{id}</span>;
}
