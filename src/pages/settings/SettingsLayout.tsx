import { VerticalNavigation } from '@sckyzo/cosmos-react';
import type { ReactNode } from 'react';

export type SettingsSectionLink = { id: string; label: string };

// Smooth, unless the user asks for less motion.
const scrollTo = (id: string) => {
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  document.getElementById(id)?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' });
};

/**
 * The frame of a Settings tab: its sections in one column, `max-w-3xl`, and on `lg` and wider a
 * list of them on the left, whose links scroll to a section. No active state: a link only jumps.
 */
export function SettingsLayout({
  sections,
  children,
}: {
  sections: SettingsSectionLink[];
  children: ReactNode;
}) {
  return (
    <div className="lg:grid lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-8">
      <div className="hidden lg:block">
        <VerticalNavigation aria-label="Sections" className="sticky top-4">
          {sections.map(({ id, label }) => (
            <VerticalNavigation.Item
              key={id}
              href={`#${id}`}
              onClick={(event) => {
                event.preventDefault();
                scrollTo(id);
              }}
            >
              {label}
            </VerticalNavigation.Item>
          ))}
        </VerticalNavigation>
      </div>
      <div className="flex max-w-3xl flex-col gap-6">{children}</div>
    </div>
  );
}
