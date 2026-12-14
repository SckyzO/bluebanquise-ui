import { SectionCard } from '@sckyzo/cosmos-react';
import type { ReactNode } from 'react';

/**
 * One section of a Settings tab: a card with its title, and an `id` for the section list to jump
 * to. Its rows are Cosmos `FormRow`s, which this frame separates with a line. Cosmos 0.12.0's
 * `SectionCard` takes no `id`, hence the wrapper.
 */
export function SettingsSection({
  id,
  title,
  description,
  badge,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  badge?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div id={id} className="scroll-mt-20">
      <SectionCard as="h2" title={title} desc={description} badge={badge}>
        <div className="divide-y divide-(--color-border-subtle) [&>*]:py-3 [&>:first-child]:pt-0 [&>:last-child]:pb-0">
          {children}
        </div>
      </SectionCard>
    </div>
  );
}
