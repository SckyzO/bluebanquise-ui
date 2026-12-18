import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { SectionLinks } from './SectionLinks';
import type { HostSection } from './sections';

function show(over: Partial<Parameters<typeof SectionLinks>[0]> = {}) {
  render(
    <MemoryRouter initialEntries={['/hosts/c017/logs']}>
      <SectionLinks current="logs" failed={0} total={9} running={3} journal={0} {...over} />
    </MemoryRouter>
  );
  return within(screen.getByRole('navigation', { name: 'Host sections' }));
}

const ORDER: HostSection[] = [
  'overview',
  'probes',
  'metrics',
  'jobs',
  'journal',
  'logs',
  'console',
  'inventory',
];

describe('SectionLinks', () => {
  it('has the eight links in order, and marks only the current one', () => {
    const nav = show();
    const links = nav.getAllByRole('link');
    expect(links.map((l) => l.getAttribute('href'))).toEqual(
      ORDER.map((s) => (s === 'overview' ? '/hosts/c017' : `/hosts/c017/${s}`))
    );
    expect(links.filter((l) => l.hasAttribute('aria-current')).map((l) => l.textContent)).toEqual([
      'Logs',
    ]);
    expect(nav.getByRole('link', { name: 'Logs' })).toHaveAttribute('aria-current', 'page');
  });

  it('says the probes that fail, in a pill for the eye and words for a reader', () => {
    const nav = show({ failed: 1 });
    const link = nav.getByRole('link', { name: 'Probes: 1 of 9 failed' });
    expect(within(link).getByText('1/9')).toHaveAttribute('aria-hidden', 'true');
  });

  it('names Probes alone while every check passes', () => {
    expect(show().getByRole('link', { name: 'Probes' })).toBeInTheDocument();
  });

  it('says the running jobs, even at 0', () => {
    expect(show({ running: 0 }).getByRole('link', { name: 'Jobs: 0 running' })).toBeInTheDocument();
  });

  it("counts the Journal's lines of the last 24 h, and names it alone without", () => {
    expect(show({ journal: 2 }).getByRole('link', { name: 'Journal: 2 in 24 h' })).toBeVisible();
    cleanup();
    expect(show({ journal: 0 }).getByRole('link', { name: 'Journal' })).toBeVisible();
  });
});
