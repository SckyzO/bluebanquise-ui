import { Card, SectionLabel } from '@sckyzo/cosmos-react';
import { useId, type ReactNode } from 'react';

/**
 * A card of the Overview's right column, as the mockup draws it: a region named by its `h2`, a
 * small title in capitals with no rule under it, and a tight padding. The capitals come from CSS:
 * the heading's words stay as written, for a screen reader and for a search by name. `badge`
 * follows the title on its line, out of the heading, so the region keeps the title's name.
 */
export function SideCard({
  title,
  badge,
  children,
}: {
  title: string;
  badge?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  const heading = (
    <SectionLabel as="h2" size="lg" id={id} className={badge === undefined ? 'mb-2' : undefined}>
      {title}
    </SectionLabel>
  );
  return (
    <section aria-labelledby={id}>
      <Card padding="sm">
        {badge === undefined ? (
          heading
        ) : (
          <div className="mb-2 flex items-center gap-2">
            {heading}
            {badge}
          </div>
        )}
        {children}
      </Card>
    </section>
  );
}
