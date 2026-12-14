import { SectionCard } from '@sckyzo/cosmos-react';
import type { ReactNode, Ref } from 'react';

// A ref is what makes Cosmos give the heading its tabIndex: the section list focuses the heading
// of every section, with or without a ref of the caller's.
const NO_REF = () => {};

/** What a tab says once about a section: the list on the left and the section itself take it. */
export type SectionIdentity = { id: string; title: string };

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
  headingRef,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  badge?: ReactNode;
  /** The title, for a page that moves the focus to the section. It takes `tabIndex={-1}`. */
  headingRef?: Ref<HTMLHeadingElement>;
  children: ReactNode;
}) {
  return (
    <div id={id} className="scroll-mt-20">
      <SectionCard
        as="h2"
        title={title}
        titleRef={headingRef ?? NO_REF}
        desc={description}
        badge={badge}
      >
        <div className="divide-y divide-(--color-border) [&>*]:py-3 [&>:first-child]:pt-0 [&>:last-child]:pb-0">
          {children}
        </div>
      </SectionCard>
    </div>
  );
}
