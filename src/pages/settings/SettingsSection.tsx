import { SectionCard } from '@sckyzo/cosmos-react';
import type { ReactNode, Ref } from 'react';

/** What a tab says once about a section: the list on the left and the section itself take it. */
export type SectionIdentity = { id: string; title: string };

/**
 * One section of a Settings tab: a Cosmos `SectionCard` with its title, and an `id` for the section
 * list to jump to. Its rows are Cosmos `FormRow`s, which this frame separates with a line.
 */
export function SettingsSection({
  id,
  title,
  description,
  badge,
  headingRef,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  badge?: ReactNode;
  /** The title, for a page that moves the focus to it. Cosmos gives it `tabIndex={-1}`. */
  headingRef?: Ref<HTMLHeadingElement>;
  children: ReactNode;
}) {
  return (
    <SectionCard
      id={id}
      as="h2"
      title={title}
      titleRef={headingRef}
      desc={description}
      badge={badge}
    >
      <div className="divide-y divide-(--color-border) [&>*]:py-3 [&>:first-child]:pt-0 [&>:last-child]:pb-0">
        {children}
      </div>
    </SectionCard>
  );
}
