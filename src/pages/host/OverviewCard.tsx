import { Card } from '@sckyzo/cosmos-react';
import type { LucideIcon } from 'lucide-react';
import { useId, type ReactNode } from 'react';

/**
 * A card of the Overview's left column, drawn as the mockup's panels: a tight padding, the icon and the title in
 * semibold with what qualifies it on the same line (a badge, the range, a help mark), the link to
 * its section at the end of that line, and no rule under it. What qualifies the title goes under it
 * when the card is too narrow. A region named by its title, as a `Panel` is. `fill`: as tall as its
 * cell. `overflow`: a tooltip shows past its edge, where the page has a column beside it to go over.
 */
export function OverviewCard({
  title,
  icon: Icon,
  meta,
  action,
  fill,
  overflow,
  children,
}: {
  title: string;
  /** The section's icon, before the title. */
  icon: LucideIcon;
  meta?: ReactNode;
  action?: ReactNode;
  fill?: boolean;
  overflow?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={fill === true ? 'h-full' : undefined}>
      <Card
        padding="sm"
        // Cosmos's Card hides what overflows, and leaves its own class on it: hence the `!`.
        className={`px-3.5 ${fill === true ? 'h-full' : ''} ${
          overflow === true ? '@min-[48rem]/overview:overflow-visible!' : ''
        }`}
      >
        <div className="mb-2 flex items-baseline gap-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5">
            <h2 id={id} className="flex items-center gap-1.5 text-base leading-tight font-semibold">
              <Icon aria-hidden className="size-4 shrink-0 text-(--color-text-secondary)" />
              {title}
            </h2>
            {meta}
          </div>
          {/* The title gives way to the link, never the other way. */}
          {action !== undefined && <div className="shrink-0">{action}</div>}
        </div>
        {children}
      </Card>
    </section>
  );
}

/** Quiet text beside a card's title: where its data comes from, its range, when it was read. */
export function CardMeta({ children }: { children: ReactNode }) {
  return <span className="text-xs text-(--color-text-secondary)">{children}</span>;
}
