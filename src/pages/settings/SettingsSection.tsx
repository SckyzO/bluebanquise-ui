import { SectionCard } from '@sckyzo/cosmos-react';
import { useCallback, type ReactNode, type Ref } from 'react';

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
  // A ref is what makes Cosmos give the heading its tabIndex: the section list focuses it, with or
  // without a ref of the caller's.
  const setHeading = useCallback(
    (el: HTMLHeadingElement | null) => {
      if (typeof headingRef === 'function') headingRef(el);
      else if (headingRef) headingRef.current = el;
    },
    [headingRef]
  );
  return (
    <div id={id} className="scroll-mt-20">
      <SectionCard as="h2" title={title} titleRef={setHeading} desc={description} badge={badge}>
        <div className="divide-y divide-(--color-border) [&>*]:py-3 [&>:first-child]:pt-0 [&>:last-child]:pb-0">
          {children}
        </div>
      </SectionCard>
    </div>
  );
}
