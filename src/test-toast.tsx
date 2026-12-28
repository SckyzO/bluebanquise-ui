import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { vi } from 'vitest';

/** What each call of a mocked `toast.success`, `toast.error`… shows: its title, then its text. */
export const toastsOf = (show: unknown): [ReactNode, string][] =>
  vi
    .mocked(show as (title: ReactNode, more?: { description?: ReactNode }) => void)
    .mock.calls.map(([title, more]) => {
      const { container, unmount } = render(<>{more?.description}</>);
      const text = container.textContent;
      unmount();
      return [title, text];
    });
