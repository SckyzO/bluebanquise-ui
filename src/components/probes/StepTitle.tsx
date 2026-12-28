/** The title of a step of the panel, with its number: the steps are all in view, in any order. */
export function StepTitle({ n, title }: { n: number; title: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="grid size-5.5 shrink-0 place-items-center rounded-full bg-gray-200 text-xs font-medium text-(--color-text-primary) dark:bg-gray-700">
        {n}
      </span>
      <h3 className="text-base font-semibold">{title}</h3>
    </div>
  );
}
