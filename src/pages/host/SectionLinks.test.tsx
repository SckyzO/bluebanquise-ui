import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { SectionLinks } from './SectionLinks';
import type { HostSection } from './sections';

function show(over: Partial<Parameters<typeof SectionLinks>[0]> = {}) {
  render(
    <MemoryRouter initialEntries={['/hosts/c017/logs']}>
      <SectionLinks
        current="logs"
        failed={0}
        total={9}
        running={3}
        journal={0}
        gpus={null}
        absent={new Set(['gpus'])}
        store
        {...over}
      />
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

  it('says how many fail, and not of how many, while nothing says how many there are', () => {
    const link = show({ failed: 2, total: null }).getByRole('link', { name: 'Probes: 2 failed' });
    expect(within(link).getByText('2')).toHaveAttribute('aria-hidden', 'true');
  });

  it('names Probes alone while every check passes', () => {
    expect(show().getByRole('link', { name: 'Probes' })).toBeInTheDocument();
  });

  it('says the running jobs, even at 0', () => {
    expect(show({ running: 0 }).getByRole('link', { name: 'Jobs: 0 running' })).toBeInTheDocument();
    cleanup();
    // Nothing has given them: no count rather than 0.
    expect(show({ running: null }).getByRole('link', { name: 'Jobs' })).toBeInTheDocument();
  });

  it('names the Journal Events on a site with no store, at the same address', () => {
    const link = show({ store: false, journal: 2 }).getByRole('link', {
      name: 'Events: 2 in 24 h',
    });
    expect(link).toHaveAttribute('href', '/hosts/c017/journal');
  });

  it('has no link to a section that is not there', () => {
    const nav = show({ absent: new Set(['gpus', 'probes', 'console']) });
    expect(nav.getAllByRole('link').map((l) => l.textContent)).not.toContain('Probes');
    expect(nav.queryByRole('link', { name: 'Console' })).toBeNull();
    expect(nav.getAllByRole('link')).toHaveLength(ORDER.length - 2);
  });

  it("counts the Journal's lines of the last 24 h, and names it alone without", () => {
    expect(show({ journal: 2 }).getByRole('link', { name: 'Journal: 2 in 24 h' })).toBeVisible();
    cleanup();
    expect(show({ journal: 0 }).getByRole('link', { name: 'Journal' })).toBeVisible();
  });

  it('hides the GPUs link on a host with none', () => {
    expect(show().queryByRole('link', { name: /^GPUs/ })).toBeNull();
    cleanup();
    // A host with GPUs, none in trouble: the link comes after Metrics, with no count.
    const nav = show({ gpus: { inTrouble: 0, total: 4 }, absent: new Set() });
    const names = nav.getAllByRole('link').map((l) => l.textContent);
    expect(names.slice(2, 4)).toEqual(['Metrics', 'GPUs']);
    expect(nav.getByRole('link', { name: 'GPUs' })).toHaveAttribute('href', '/hosts/c017/gpus');
  });

  it('puts a danger count on GPUs: 1 of 4 in trouble', () => {
    const nav = show({ gpus: { inTrouble: 1, total: 4 }, absent: new Set(), failed: 1 });
    const link = nav.getByRole('link', { name: 'GPUs: 1 of 4 in trouble' });
    const pill = within(link).getByText('1');
    expect(pill).toHaveAttribute('aria-hidden', 'true');
    // The same danger pill as the probes that fail.
    const probes = within(nav.getByRole('link', { name: 'Probes: 1 of 9 failed' })).getByText(
      '1/9'
    );
    expect(pill.className).toBe(probes.className);
  });
});
