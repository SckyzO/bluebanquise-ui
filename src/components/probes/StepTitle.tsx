/** The title of a step of the panel, with its number: the steps are all in view, in any order. */
export function StepTitle({ n, title, note }: { n: number; title: string; note?: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="grid size-5.5 shrink-0 place-items-center rounded-full bg-gray-200 text-xs font-medium text-(--color-text-primary) dark:bg-gray-700">
        {n}
      </span>
      <h3 className="shrink-0 text-base font-semibold">{title}</h3>
      {note !== undefined && <p className="text-sm text-(--color-text-secondary)">{note}</p>}
    </div>
  );
}
