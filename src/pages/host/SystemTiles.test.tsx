import { render as rtlRender, screen, within } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../app/appearance';
import { DEFAULT_PREFERENCES } from '../../app/preferences';
import { PreferencesContext } from '../../app/preferencesContext';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { hostFixture, type FixtureName } from './fixtures/hosts';
import { SystemTiles } from './SystemTiles';

const render = (ui: ReactElement) => rtlRender(ui, { wrapper: MemoryRouter });

// The zone is UTC, so "since HH:MM UTC" does not depend on the machine.
function InUtc({ now, children }: { now: number; children: ReactNode }) {
  const source = {
    subscribe: () => () => {},
    getSnapshot: () => ({ now }),
  } as unknown as DataSource;
  return (
    <PreferencesContext
      value={{
        preferences: { ...DEFAULT_PREFERENCES, times: 'utc' },
        setPreference: () => {},
        appearance: DEFAULT_APPEARANCE,
        setAppearance: () => {},
      }}
    >
      <DataSourceProvider source={source}>{children}</DataSourceProvider>
    </PreferencesContext>
  );
}

function tiles(name: FixtureName) {
  const input = hostFixture(name);
  const now = input.sources.slurm.asOf + 23_000;
  render(
    <InUtc now={now}>
      <SystemTiles input={input} />
    </InUtc>
  );
  return { input, now };
}

/** A card, by the system it names: the link of the Alerts card, else the block holding its label. */
const card = (name: string) => {
  const label = within(screen.getByRole('region', { name: 'Systems' })).getByText(name, {
    exact: true,
  });
  return (label.closest('a') ??
    label.closest('[data-kpi-card], article, div')!.parentElement!) as HTMLElement;
};

describe('SystemTiles', () => {
  it('is a section named Systems with four cards in order', () => {
    tiles('c017');
    const section = screen.getByRole('region', { name: 'Systems' });
    const order = ['Supervision', 'Slurm', 'Power', 'Alerts'];
    const text = section.textContent!;
    const at = order.map((n) => text.indexOf(n));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it('c017: Supervision says Error and the failing check', () => {
    tiles('c017');
    expect(card('Supervision')).toHaveTextContent('Error');
    expect(card('Supervision')).toHaveTextContent('Kernel errors (dmesg) failed');
  });

  it('c017: Alerts is a link to the host-filtered Alerts page, with the firing count', () => {
    tiles('c017');
    const alerts = screen.getByRole('link', { name: /Alerts/ });
    expect(alerts).toHaveAttribute('href', '/alerts?q=c017');
    expect(alerts).toHaveTextContent('1 firing');
  });

  it('svc4: Alerts says the silenced alert', () => {
    tiles('svc4');
    expect(card('Alerts')).toHaveTextContent('1 silenced');
    expect(card('Alerts')).toHaveTextContent('Silenced: NodeClockSkew');
  });

  it('c288: Alerts says the pending alert', () => {
    tiles('c288');
    expect(card('Alerts')).toHaveTextContent('1 pending');
  });

  it('c330: Slurm says the host still takes jobs', () => {
    tiles('c330');
    expect(card('Slurm')).toHaveTextContent('Ready for jobs: it still takes jobs');
  });

  it('draws each state with a mark, then its word', () => {
    tiles('c017');
    for (const name of ['Supervision', 'Slurm', 'Power', 'Alerts']) {
      expect(card(name).querySelector('.forced-color-adjust-none'), name).not.toBeNull();
    }
  });

  it('keeps each card to its own system', () => {
    tiles('c017');
    expect(card('Supervision')).not.toHaveTextContent('Slurm');
    expect(card('Slurm')).not.toHaveTextContent('Power');
    expect(card('Power')).not.toHaveTextContent('Alerts');
    expect(card('Alerts')).not.toHaveTextContent('Supervision');
  });

  it('has no "Federated state"', () => {
    tiles('c017');
    expect(screen.queryByText('Federated state')).toBeNull();
  });
});
