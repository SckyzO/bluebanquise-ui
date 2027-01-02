import { PageContainer } from '@sckyzo/cosmos-react';
import type { ReactNode } from 'react';

/**
 * The frame of Settings and Profile, as wide as a text needs. The node map has its preview beside
 * the states: its tab alone is `wide`.
 */
export function FormPage({ wide, children }: { wide: boolean; children: ReactNode }) {
  return (
    <PageContainer
      width={wide ? 'full' : 'default'}
      className={wide ? '*:mx-auto *:max-w-[1400px]' : undefined}
    >
      {children}
    </PageContainer>
  );
}
