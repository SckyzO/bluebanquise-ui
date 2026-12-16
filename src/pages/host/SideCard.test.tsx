import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SideCard } from './SideCard';

describe('SideCard', () => {
  it('is a region named by its h2, in its words as written', () => {
    render(<SideCard title="Identity">body</SideCard>);
    const region = screen.getByRole('region', { name: 'Identity' });
    expect(within(region).getByRole('heading', { level: 2 })).toHaveTextContent(/^Identity$/);
    expect(region).toHaveTextContent('body');
  });

  it('puts the badge right after the title, on its line, out of the heading', () => {
    render(
      <SideCard title="Notes" badge={<span>Demo</span>}>
        body
      </SideCard>
    );
    // The badge qualifies the title: the region and its heading keep the title's name.
    const region = screen.getByRole('region', { name: 'Notes' });
    const heading = within(region).getByRole('heading', { level: 2, name: 'Notes' });
    const badge = within(region).getByText('Demo');
    expect(heading).not.toContainElement(badge);
    expect(heading.parentElement).toContainElement(badge);
    expect(heading.nextElementSibling).toBe(badge);
  });
});
