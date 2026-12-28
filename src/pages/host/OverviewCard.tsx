import { SectionCard } from '@sckyzo/cosmos-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

/**
 * A card of the Overview: the tight `xs` size of `SectionCard`, its icon in a tile, the title with
 * what qualifies it on the same line (a badge, the range, a help mark), which goes under it when the
 * card is too narrow, and the link to its section at the end of that line. `fill`: as tall as its
 * cell. `overflow`: a tooltip shows past its edge: under it at every width, and beside it where the
 * page has a column there to go over.
 */
export function OverviewCard({
  title,
  icon,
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
  return (
    <SectionCard
      as="h2"
      size="xs"
      title={title}
      icon={icon}
      badge={meta}
      action={action}
      className={`${fill === true ? 'h-full' : ''} ${
        overflow === true
          ? '[&>div]:overflow-x-clip! [&>div]:overflow-y-visible! @min-[48rem]/overview:[&>div]:overflow-visible!'
          : ''
      }`}
    >
      {children}
    </SectionCard>
  );
}

/** Quiet text beside a card's title: where its data comes from, its range, when it was read. */
export function CardMeta({ children }: { children: ReactNode }) {
  return <span className="text-xs text-(--color-text-secondary)">{children}</span>;
}
