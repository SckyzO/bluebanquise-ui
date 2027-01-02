import { PageContainer } from '@sckyzo/cosmos-react';
import type { ReactNode } from 'react';

/**
 * The frame of Settings and Profile, as wide as a text needs. The Node map tab alone is `wide`, for
 * the editor, which has the preview beside the states.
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
