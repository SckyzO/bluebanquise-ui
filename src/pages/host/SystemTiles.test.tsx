import { nodeGridStateClass } from '@sckyzo/cosmos-react';
import { render as rtlRender, screen, within } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../app/appearance';
import { DEFAULT_PREFERENCES } from '../../app/preferences';
import { PreferencesContext } from '../../app/preferencesContext';
import type { Layer } from '../../components/mapLayers';
import { DEFAULT_NODE_MAP_STYLE, lookOf } from '../../components/nodeMapStyle';
import { DataSourceProvider, type DataSource } from '../../data/source';
import type { SlurmJob } from '../../data/model';
import { hostFixture, type FixtureName } from '../../data/fixtures/hosts';
import { readsAt } from '../../data/fixtures/snapshot';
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

function tiles(
  name: FixtureName,
  bend?: (input: ReturnType<typeof hostFixture>) => void,
  running: SlurmJob[] | null = []
) {
  const input = hostFixture(name);
  bend?.(input);
  const now = input.sources.slurm.asOf + 23_000;
  render(
    <InUtc now={now}>
      <SystemTiles input={input} running={running} />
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

  it('mg1: Alerts says the pending alert', () => {
    tiles('mg1');
    expect(card('Alerts')).toHaveTextContent('1 pending');
  });

  it('c330: Slurm says the host still takes jobs', () => {
    tiles('c330');
    expect(card('Slurm')).toHaveTextContent('Not drained: new jobs can still start');
  });

  it('says that a drained node is still draining, with the mark of a drain', () => {
    tiles(
      'c017',
      (input) => {
        input.detail.host = { ...input.detail.host, draining: true };
      },
      null
    );
    expectMark('Slurm', 'Draining', 'slurm', 'drain');
    expect(card('Slurm')).toHaveTextContent('Jobs still run on it');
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

  it('a tile with no data time shows no time next to its name', () => {
    tiles('c017', (input) => {
      input.reads = readsAt(null);
    });
    expect(card('Alerts').querySelector('time')).toBeNull();
    expect(card('Supervision').querySelector('time')).not.toBeNull();
  });

  // The state's words, then the mark the map draws for it: the mark is the first thing of the value.
  const value = (name: string, word: string) => within(card(name)).getByText(word, { exact: true });
  const expectMark = (name: string, word: string, layer: Layer, state: string) => {
    const el = value(name, word);
    const mark = el.firstElementChild as HTMLElement;
    expect(mark.querySelector('.forced-color-adjust-none'), `${name}: mark first`).not.toBeNull();
    // The word follows the mark in the DOM, and is all the text the value has.
    expect(el.lastChild?.nodeType).toBe(Node.TEXT_NODE);
    expect(el.textContent).toBe(word);
    const look = lookOf(DEFAULT_NODE_MAP_STYLE, layer, state);
    const inner = mark.querySelector('.forced-color-adjust-none')!;
    for (const c of nodeGridStateClass(look).trim().split(/\s+/)) {
      expect(inner.classList.contains(c), `${name}: ${c}`).toBe(true);
    }
  };

  it('draws the mark before the word, in the look of the layer state', () => {
    tiles('c017');
    expectMark('Supervision', 'Error', 'sup', 'error');
    expectMark('Slurm', 'Drained', 'slurm', 'drain');
    expectMark('Power', 'On', 'power', 'ok');
    expectMark('Alerts', '1 firing', 'alerts', 'error');
  });

  it('a stale pack draws the Unknown mark and says Unknown', () => {
    tiles('stale-slurm');
    expectMark('Slurm', 'Unknown', 'slurm', 'unknown');
    expect(card('Slurm')).not.toHaveTextContent(/Idle|Mixed|Allocated|Drained|Down/);
  });

  it('alerts that never answered draw the Unknown mark and say Unknown', () => {
    tiles('c001', (input) => {
      input.reads = readsAt(null);
    });
    expectMark('Alerts', 'Unknown', 'alerts', 'unknown');
    expect(card('Alerts')).toHaveTextContent('No data yet from Alertmanager');
    expect(card('Alerts')).not.toHaveTextContent('None firing');
  });

  it('a host outside Slurm says None, with the none mark', () => {
    tiles('io01');
    expectMark('Slurm', 'None', 'slurm', 'none');
    expect(card('Slurm')).toHaveTextContent('Not a Slurm node');
  });

  it('names each tile as a group, for a screen reader', () => {
    tiles('c017');
    const section = within(screen.getByRole('region', { name: 'Systems' }));
    for (const name of ['Supervision', 'Slurm', 'Power', 'Alerts']) {
      expect(section.getByRole('group', { name })).toBeInTheDocument();
    }
  });
});
