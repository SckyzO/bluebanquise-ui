import { SectionCard } from '@sckyzo/cosmos-react';
import type { ReactNode } from 'react';

/** One card of the page. Later features add theirs next to what they control. */
export function SettingsSection({
  title,
  hint,
  badge,
  children,
}: {
  title: string;
  hint?: string;
  badge?: ReactNode;
  children: ReactNode;
}) {
  return (
    <SectionCard as="h2" title={title} desc={hint} badge={badge}>
      {children}
    </SectionCard>
  );
}
