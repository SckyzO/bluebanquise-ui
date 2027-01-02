import { SectionCard } from '@sckyzo/cosmos-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

/**
 * A card of the Overview: the tight `xs` size of `SectionCard`, its icon in a tile, the title with
 * what qualifies it on the same line (a badge, the range, a help mark), which goes under it when the
 * card is too narrow, and the link to its section at the end of that line. `fill`: as tall as its
 * cell. `holds`: as tall, and no taller for what it holds, which shrinks or scrolls in it.
 */
export function OverviewCard({
  title,
  icon,
  meta,
  action,
  fill,
  holds,
  children,
}: {
  title: string;
  /** The section's icon, before the title. */
  icon: LucideIcon;
  meta?: ReactNode;
  action?: ReactNode;
  fill?: boolean;
  holds?: boolean;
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
      className={fill === true || holds === true ? 'h-full' : undefined}
      // The body of the card is never smaller than its content without it.
      minBodyHeight={holds === true ? 'min-h-0' : undefined}
    >
      {children}
    </SectionCard>
  );
}

/** Quiet text beside a card's title: where its data comes from, its range, when it was read. */
export function CardMeta({ children }: { children: ReactNode }) {
  return <span className="text-xs text-(--color-text-secondary)">{children}</span>;
}
