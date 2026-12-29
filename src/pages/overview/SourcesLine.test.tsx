import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { OPTIONAL_TOOLS, type OptionalTool } from '../../app/mode';
import { RoleContext, roleValue, type Role } from '../../app/role';
import { ToolsContext } from '../../app/site';
import { CAN_ALL } from '../../data/fixtures/can';
import type { ReadState, Snapshot, SourceTile } from '../../data/model';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { SourcesLine } from './SourcesLine';

function mount(
  source: DataSource = createSimulatorSource(),
  role: Role = 'operator',
  tools: readonly OptionalTool[] = OPTIONAL_TOOLS
) {
  return render(
    <DataSourceProvider source={source}>
      <RoleContext value={roleValue({ user: 'jdoe', role }, CAN_ALL, () => {})}>
        <ToolsContext value={new Set(tools)}>
          <MemoryRouter>
            <SourcesLine />
          </MemoryRouter>
        </ToolsContext>
      </RoleContext>
    </DataSourceProvider>
  );
}

// The simulator with some sources replaced, and some reads.
function withSources(
  change: (from: Snapshot) => Partial<Snapshot['sources']>,
  reads: Partial<Snapshot['reads']> = {}
): DataSource {
  const source = createSimulatorSource();
  let last: { from: Snapshot; to: Snapshot } | null = null;
  return {
    ...source,
    getSnapshot() {
      const from = source.getSnapshot();
      if (last?.from !== from) {
        const sources = { ...from.sources, ...change(from) };
        last = { from, to: { ...from, sources, reads: { ...from.reads, ...reads } } };
      }
      return last.to;
    },
  };
}

const NEVER: SourceTile = {
  text: '',
  version: null,
  asOf: 0,
  refresh: null,
  failure: null,
};

const items = () =>
  within(screen.getByRole('list', { name: 'Data sources' })).getAllByRole('listitem');
/** The name of each source, with its words. */
const names = () => items().map((li) => within(li).getByRole('button').textContent);
const source = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) });
/** Its dot: the class that colors it. */
const dot = (name: string) => source(name).querySelector('.rounded-full')!.className;
const tooltip = (name: string) =>
  document.getElementById(source(name).getAttribute('aria-describedby')!)!;
const isOpen = (name: string) => tooltip(name).className.includes('opacity-100');

const ALL = ['Supervision', 'Operation', 'Slurm', 'Alertmanager', 'Prometheus', 'Loki'];

describe('the line of the sources', () => {
  it('names the six, with nothing more while they answer', () => {
    mount();
    expect(names()).toEqual(ALL);
    for (const name of ALL) expect(dot(name)).toContain('bg-green');
  });

  it('says after its name what is wrong with one, and of that one alone', () => {
    const simulated = createSimulatorSource();
    mount(simulated);
    act(() => simulated.director.stopPrometheus(true));
    expect(names()).toEqual(ALL.map((n) => (n === 'Prometheus' ? 'Prometheus, no answer' : n)));
    expect(dot('Prometheus')).toContain('bg-red');
    expect(source('Prometheus')).toHaveAccessibleName('Prometheus, no answer');
    expect(source('Prometheus')).toHaveAccessibleDescription(/^Does not answer\. \d+ pending, /);
  });

  it('has its own color for old data, and a hollow dot for none', () => {
    mount(
      withSources((from) => ({
        slurm: { ...from.sources.slurm, asOf: from.now - 600_000 },
        operation: NEVER,
      }))
    );
    expect(source('Slurm')).toHaveAccessibleName('Slurm, old data');
    expect(dot('Slurm')).toContain('bg-amber');
    expect(source('Operation')).toHaveAccessibleName('Operation, no data yet');
    expect(dot('Operation')).not.toContain('bg-');
    expect(source('Operation')).toHaveAccessibleDescription('No answer yet from Operation.');
  });

  it('dates Alertmanager by the read of its alerts', () => {
    const alerts: ReadState = { asOf: null, failure: null };
    mount(withSources(() => ({}), { alerts }));
    expect(source('Alertmanager')).toHaveAccessibleName('Alertmanager, no data yet');
  });

  it('says that a Slurm pack could not read Slurm, or has read nothing of it yet', () => {
    const text = 'Slurm not read: sinfo: error: Unable to contact slurm controller';
    const { unmount } = mount(withSources((from) => ({ slurm: { ...from.sources.slurm, text } })));
    expect(source('Slurm')).toHaveAccessibleName('Slurm, error');
    expect(source('Slurm')).toHaveAccessibleDescription(/^Slurm not read: sinfo/);
    unmount();
    mount(withSources(() => ({}), { slurmSummary: { asOf: null, failure: null } }));
    expect(source('Slurm')).toHaveAccessibleName('Slurm, no data yet');
  });

  it('gives the refresh period and the version of a pack, and none for a tool', () => {
    mount();
    expect(source('Slurm')).toHaveAccessibleDescription(
      /Updated \d+ seconds? ago\. Refreshes every 30 s\. Slurm pack \d+\.\d+\.\d+\.$/
    );
    expect(source('Loki')).toHaveAccessibleDescription(
      /^(No|\d+) pack events? in 24 h\. Updated \d+ seconds? ago\.$/
    );
  });

  it('has Loki for operators only, and not configured on a site without it', () => {
    const { unmount } = mount(createSimulatorSource(), 'viewer');
    expect(source('Loki')).toHaveAccessibleName('Loki, for operators only');
    unmount();
    for (const role of ['operator', 'viewer'] as const) {
      const site = mount(createSimulatorSource(), role, []);
      expect(source('Loki')).toHaveAccessibleName('Loki, not configured');
      site.unmount();
    }
  });

  describe('the tooltip of a source', () => {
    it('opens on focus, and closes on Escape and when the focus leaves', () => {
      mount();
      expect(isOpen('Slurm')).toBe(false);
      act(() => source('Slurm').focus());
      expect(isOpen('Slurm')).toBe(true);
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(isOpen('Slurm')).toBe(false);
      act(() => source('Loki').focus());
      act(() => source('Loki').blur());
      expect(isOpen('Loki')).toBe(false);
    });

    it('opens on a click, and closes on a second one', () => {
      mount();
      fireEvent.click(source('Slurm'));
      expect(isOpen('Slurm')).toBe(true);
      fireEvent.click(source('Slurm'));
      expect(isOpen('Slurm')).toBe(false);
    });

    it('stays open after a tap, whose hover and focus come before its click, and its mouse leaves', () => {
      mount();
      const tap = () => {
        fireEvent.pointerDown(source('Slurm'), { pointerType: 'touch' });
        fireEvent.mouseEnter(source('Slurm').parentElement!);
        act(() => source('Slurm').focus());
        fireEvent.click(source('Slurm'));
        fireEvent.mouseLeave(source('Slurm').parentElement!);
      };
      tap();
      expect(isOpen('Slurm')).toBe(true);
      tap();
      expect(isOpen('Slurm')).toBe(false);
      tap();
      fireEvent.keyDown(source('Slurm'), { key: 'Escape' });
      expect(isOpen('Slurm')).toBe(false);
      tap();
      act(() => source('Slurm').blur());
      expect(isOpen('Slurm')).toBe(false);
    });
  });
});
