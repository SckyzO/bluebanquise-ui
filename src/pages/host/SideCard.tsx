import { Card, SectionLabel } from '@sckyzo/cosmos-react';
import { useId, type ReactNode } from 'react';

/**
 * A card of the Overview's right column, as the mockup draws it: a region named by its `h2`, a
 * small title in capitals with no rule under it, and a tight padding. The capitals come from CSS:
 * the heading's words stay as written, for a screen reader and for a search by name.
 */
export function SideCard({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <Card padding="sm">
        <SectionLabel as="h2" size="lg" id={id} className="mb-2">
          {title}
        </SectionLabel>
        {children}
      </Card>
    </section>
  );
}
