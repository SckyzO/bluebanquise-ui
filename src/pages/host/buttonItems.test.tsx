// The band's and the card's buttons open the dialog of a menu item: the host page's `open` finds
// the item in `menuItems([host])`, and does nothing when it is missing or disabled. Whatever state
// shows a button must so give an enabled item of its kind, or a change to either rule would leave
// a button that does nothing.
import { fireEvent, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../app/appearance';
import { DEFAULT_PREFERENCES } from '../../app/preferences';
import { PreferencesContext } from '../../app/preferencesContext';
import { menuItems } from '../../components/actions/menuItems';
import type { Host, SlurmState } from '../../data/model';
import { slurmPackState } from '../../data/rules';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { attentionRows, rowAction } from './attention';
import { BackToProduction } from './BackToProduction';
import { hostFixture, type FixtureName } from './fixtures/hosts';
import { productionFacts, productionOf, productionSteps, type HostInput } from './production';

const MIN = 60_000;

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

const FIXTURES: FixtureName[] = [
  'c017',
  'c017-mockup',
  'c098',
  'g013',
  'c211',
  'c212',
  'c145',
  'io01',
  'c001',
  'stale-slurm',
  'never-probed',
  'never-operation',
  'never-slurm',
  'never-supervision',
];

const BASE = hostFixture('c017');
// After every time the seeded c017 holds: a record then is one the steps count.
const T =
  Math.max(
    BASE.sources.supervision.asOf,
    BASE.sources.slurm.asOf,
    BASE.sources.operation.asOf,
    BASE.detail.supervision.lastProbe ?? 0
  ) + MIN;

interface Bend {
  latched: boolean;
  supervision: 'ok' | 'maintenance' | 'error';
  slurm: SlurmState | null;
  /** Repaired: a note written, then a pass where every check passed, so the steps move on. */
  repaired: boolean;
}

/** c017 as the packs would say it in `bend`. */
function bent({ latched, supervision, slurm, repaired }: Bend): HostInput {
  const { detail } = BASE;
  const packs: Host['packs'] = { ...detail.host.packs, supervision };
  const slurmPack = slurmPackState(slurm, false);
  if (slurmPack === null) delete packs.slurm;
  else packs.slurm = slurmPack;
  const out = slurm === 'drain' || slurm === 'down';
  return {
    ...BASE,
    detail: {
      ...detail,
      host: {
        ...detail.host,
        packs,
        latched,
        slurm,
        slurmReason: out ? '[jdoe] disk swap' : '',
        slurmReasonAt: out ? T - 60 * MIN : null,
      },
      supervision: {
        ...detail.supervision,
        lastProbe: repaired ? T + MIN : detail.supervision.lastProbe,
        probes: repaired
          ? detail.supervision.probes.map((p) => ({ ...p, ok: true, output: '' }))
          : detail.supervision.probes,
        maintenance:
          supervision === 'maintenance'
            ? { since: T - 60 * MIN, by: 'jdoe', reason: 'disk swap' }
            : null,
      },
      store: {
        ...detail.store,
        notes: repaired
          ? [{ id: 'n1', hosts: [detail.host.name], text: 'DIMM B2 replaced', by: 'jdoe', at: T }]
          : [],
        logbook: [],
      },
    },
  };
}

const STATES: [string, HostInput][] = [
  ...FIXTURES.map((name): [string, HostInput] => [name, hostFixture(name)]),
  ...[false, true].flatMap((latched) =>
    (['ok', 'maintenance', 'error'] as const).flatMap((supervision) =>
      (['idle', 'drain', 'down', null] as const).flatMap((slurm) =>
        [false, true].map((repaired): [string, HostInput] => [
          JSON.stringify({ latched, supervision, slurm, repaired }),
          bent({ latched, supervision, slurm, repaired }),
        ])
      )
    )
  ),
];

/** The kinds the band's buttons ask for: one per row that has an action on the host. */
function bandKinds(input: HostInput): string[] {
  return attentionRows(input).flatMap((row) => {
    const action = rowAction(row);
    return action === 'ack' || action === 'maintStop' || action === 'resume' ? [action] : [];
  });
}

/**
 * The kinds the card's enabled buttons ask for, read by clicking each, as the page draws the card:
 * only while the host is out of production. The logbook is the page's own dialog, and Probe now
 * sends at once.
 */
function cardKinds(input: HostInput): string[] {
  if (productionOf(input).state !== 'out') return [];
  const steps = productionSteps(input);
  const { facts, suggestions } = productionFacts(input, steps);
  const onOpen = vi.fn();
  const { container, unmount } = render(
    <InUtc now={T + 2 * MIN}>
      <BackToProduction
        input={input}
        steps={steps}
        facts={facts}
        suggestions={suggestions}
        running={null}
        onOpen={onOpen}
        onProbe={() => {}}
        onRun={() => {}}
        onStop={() => {}}
      />
    </InUtc>
  );
  for (const button of container.querySelectorAll<HTMLButtonElement>(
    'button:not(:disabled):not([data-run])'
  )) {
    fireEvent.click(button);
  }
  unmount();
  return onOpen.mock.calls.map(([kind]) => kind as string).filter((kind) => kind !== 'logbook');
}

describe("the band's and the card's buttons", () => {
  it('each finds an enabled item of the menu in the state that shows it', () => {
    const seen = { band: new Set<string>(), card: new Set<string>() };
    for (const [state, input] of STATES) {
      const items = menuItems([input.detail.host], {
        role: 'operator',
        sources: input.sources,
        silences: [],
      });
      const enabled = (kind: string) => items.some((i) => i.key === kind && i.disabled === null);
      for (const kind of bandKinds(input)) {
        seen.band.add(kind);
        expect(enabled(kind), `the band's ${kind} on ${state}`).toBe(true);
      }
      for (const kind of cardKinds(input)) {
        seen.card.add(kind);
        expect(enabled(kind), `the card's ${kind} on ${state}`).toBe(true);
      }
    }
    // Every button shows in one state at least: none is left out of the check.
    expect([...seen.band].sort()).toEqual(['ack', 'maintStop', 'resume']);
    expect([...seen.card].sort()).toEqual([
      'ack',
      'drain',
      'maintStart',
      'maintStop',
      'note',
      'resume',
    ]);
  }, 30_000);
});
