import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import type { OptionalTool } from '../../../app/mode';
import type { Role } from '../../../app/role';
import { ToolsContext } from '../../../app/site';
import { WIDGET_INFO, type WidgetId } from '../../../components/widgetLines';
import { DEFAULT_OVERVIEW } from '../../../config';
import type { PackId, Snapshot } from '../../../data/model';
import { NOW, makeHost, makeSnapshot } from '../../operations/fixtures/ops';
import { fakeSource, nowWrapper } from '../../operations/fixtures/source';
import { WIDGETS } from './registry';
import { useWidgetSite } from './useWidgetSite';

const IDS = Object.keys(WIDGET_INFO) as WidgetId[];

/** A site without these packs. */
function without(...packs: PackId[]): Partial<Snapshot> {
  const { sources } = makeSnapshot();
  const failure = {
    ...{ kind: 'absent', message: 'HTTP 404', since: NOW, count: 2 },
    refusedLogin: false,
  } as const;
  const gone = packs.map((p) => [p, { ...sources[p], asOf: 0, failure }]);
  return { sources: { ...sources, ...Object.fromEntries(gone) } };
}

describe('the registry', () => {
  it('has each widget once, and the page starts with some of them', () => {
    expect(Object.keys(WIDGETS).sort()).toEqual([...IDS].sort());
    const placed = DEFAULT_OVERVIEW.widgets.flat();
    expect(placed).toEqual([...new Set(placed)]);
  });

  const none = without('operation', 'slurm');
  const noPack = without('supervision', 'operation', 'slurm');
  const RACKS = { hosts: [makeHost('c1'), makeHost('c2', { rack: 'r01' })] };
  const UNREAD = { reads: { ...makeSnapshot().reads, inventory: { asOf: null, failure: null } } };
  const LOKI: readonly OptionalTool[] = ['loki'];
  const LOADS: WidgetId[] = ['allocated', 'power', 'load'];
  // The load is what Slurm has given to jobs.
  const NO_SLURM: WidgetId[] = ['power', 'load'];
  it.each<[string, Partial<Snapshot>, readonly OptionalTool[], Role, WidgetId[]]>([
    [
      'a site with it all',
      {},
      LOKI,
      'operator',
      [...LOADS, 'happened', 'queue', 'plans', 'mine', 'storage'],
    ],
    ['no Loki', {}, [], 'operator', [...LOADS, 'happened', 'queue', 'plans', 'mine', 'storage']],
    [
      'no Loki, and Slurm alone',
      without('operation'),
      [],
      'operator',
      [...LOADS, 'happened', 'queue', 'plans', 'mine', 'storage'],
    ],
    [
      'no Loki, and Operation alone',
      without('slurm'),
      [],
      'operator',
      [...NO_SLURM, 'happened', 'plans', 'mine', 'storage'],
    ],
    [
      'no Operation, no Slurm',
      none,
      LOKI,
      'operator',
      [...NO_SLURM, 'happened', 'plans', 'mine', 'storage'],
    ],
    ['none of the three', none, [], 'operator', [...NO_SLURM, 'plans', 'mine', 'storage']],
    ['a viewer', {}, LOKI, 'viewer', [...LOADS, 'queue', 'plans', 'storage']],
    ['a viewer without Slurm', without('slurm'), LOKI, 'viewer', [...NO_SLURM, 'plans', 'storage']],
    [
      'racks',
      RACKS,
      LOKI,
      'operator',
      [...LOADS, 'happened', 'queue', 'plans', 'mine', 'racks', 'mine-racks', 'storage'],
    ],
    ['racks, a viewer', RACKS, LOKI, 'viewer', [...LOADS, 'queue', 'plans', 'racks', 'storage']],
    [
      'racks, and no pack',
      { ...RACKS, ...noPack },
      LOKI,
      'operator',
      [...NO_SLURM, 'happened', 'plans', 'mine', 'storage'],
    ],
    [
      'hosts not read yet',
      UNREAD,
      LOKI,
      'viewer',
      [...LOADS, 'queue', 'plans', 'racks', 'storage'],
    ],
  ])('offers what the site and the role have: %s', (_, over, tools, role, offered) => {
    const Now = nowWrapper(fakeSource(makeSnapshot(over)).source, role);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <Now>
        <ToolsContext value={new Set(tools)}>{children}</ToolsContext>
      </Now>
    );
    const site = renderHook(useWidgetSite, { wrapper }).result.current;
    expect(IDS.filter((id) => WIDGETS[id].isOffered(site))).toEqual(offered);
  });

  it('offers the maintenances where the source has them, whatever the role', () => {
    const { source } = fakeSource(makeSnapshot());
    for (const plans of [true, false]) {
      const wrapper = nowWrapper({ ...source, can: { ...source.can, plans } }, 'viewer');
      const site = renderHook(useWidgetSite, { wrapper }).result.current;
      expect(WIDGETS.plans.isOffered(site)).toBe(plans);
    }
  });
});
