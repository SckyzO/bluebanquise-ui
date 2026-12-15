import { StickyScrollNav } from '@sckyzo/cosmos-react';
import type { ReactNode } from 'react';

export type SettingsSectionLink = { id: string; label: string };

// The name the tests and a screen reader know the list by.
const LABELS = { landmark: 'Sections' };

/**
 * The frame of a Settings tab: its sections in one column, `max-w-3xl`, and a Cosmos
 * `StickyScrollNav` beside them on `lg` and wider (a jump select above them below that). It marks
 * the section being read, and a click scrolls to the section and moves the focus to it.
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
      <StickyScrollNav orientation="vertical" sections={sections} topOffset={16} labels={LABELS} />
      <div className="flex max-w-3xl flex-col gap-6">{children}</div>
    </div>
  );
}
