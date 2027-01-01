import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import type { OptionalTool } from '../../../app/mode';
import type { Role } from '../../../app/role';
import { ToolsContext } from '../../../app/site';
import { WIDGET_LINES, WIDGET_PLACES, type WidgetId } from '../../../components/widgetLines';
import type { Snapshot } from '../../../data/model';
import { NOW, makeSnapshot } from '../../operations/fixtures/ops';
import { fakeSource, nowWrapper } from '../../operations/fixtures/source';
import { WIDGETS } from './registry';
import { useWidgetSite } from './useWidgetSite';

const IDS = Object.keys(WIDGETS) as WidgetId[];

/** A site without these packs. */
function without(...packs: ('operation' | 'slurm')[]): Partial<Snapshot> {
  const { sources } = makeSnapshot();
  const failure = {
    ...{ kind: 'absent', message: 'HTTP 404', since: NOW, count: 2 },
    refusedLogin: false,
  } as const;
  const gone = packs.map((p) => [p, { ...sources[p], asOf: 0, failure }]);
  return { sources: { ...sources, ...Object.fromEntries(gone) } };
}

describe('the registry', () => {
  it('has the ids that have a place, each on one line at most', () => {
    expect(IDS.sort()).toEqual(Object.keys(WIDGET_PLACES).sort());
    const placed = WIDGET_LINES.flat();
    expect(placed).toEqual([...new Set(placed)]);
  });

  const none = without('operation', 'slurm');
  const LOKI: readonly OptionalTool[] = ['loki'];
  it.each<[string, Partial<Snapshot>, readonly OptionalTool[], Role, WidgetId[]]>([
    ['a site with it all', {}, LOKI, 'operator', ['load', 'happened']],
    ['no Loki', {}, [], 'operator', ['load', 'happened']],
    ['no Loki, and Slurm alone', without('operation'), [], 'operator', ['load', 'happened']],
    ['no Loki, and Operation alone', without('slurm'), [], 'operator', ['load', 'happened']],
    ['no Operation, no Slurm', none, LOKI, 'operator', ['load', 'happened']],
    ['none of the three', none, [], 'operator', ['load']],
    ['a viewer', {}, LOKI, 'viewer', ['load']],
  ])('offers what the site and the role have: %s', (_, over, tools, role, offered) => {
    const Now = nowWrapper(fakeSource(makeSnapshot(over)).source, role);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <Now>
        <ToolsContext value={new Set(tools)}>{children}</ToolsContext>
      </Now>
    );
    const site = renderHook(useWidgetSite, { wrapper }).result.current;
    expect(WIDGET_LINES.flat().filter((id) => WIDGETS[id].isOffered(site))).toEqual(offered);
  });
});
