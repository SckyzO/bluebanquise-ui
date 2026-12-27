import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { DirectorProvider } from '../app/directorContext';
import type { Director } from '../sim/director';
import { DemoBadge } from './DemoBadge';

const badge = (director: Director | null) =>
  render(
    <DirectorProvider director={director}>
      <DemoBadge what="notes" />
    </DirectorProvider>
  );

it('marks what the demo keeps in the tab', () => {
  badge({} as Director);
  expect(screen.getByText('Demo')).toBeInTheDocument();
});

it('is nothing with no Director: a live site keeps it for good', () => {
  const { container } = badge(null);
  expect(container).toBeEmptyDOMElement();
});
