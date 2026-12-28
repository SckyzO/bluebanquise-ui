import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OPTIONAL_TOOLS, type OptionalTool } from '../../app/mode';
import { RoleContext, roleValue, type Role } from '../../app/role';
import { MissingContext, ToolsContext, type SitePart } from '../../app/site';
import { CAN_ALL } from '../../data/fixtures/can';
import type { ReadFailure, ReadState, Snapshot, SourceTile } from '../../data/model';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { SourceTiles } from './SourceTiles';

function mount(
  source: DataSource = createSimulatorSource(),
  missing: readonly SitePart[] = [],
  {
    role = 'operator',
    tools = OPTIONAL_TOOLS,
  }: { role?: Role; tools?: readonly OptionalTool[] } = {}
) {
  return render(
    <DataSourceProvider source={source}>
      <RoleContext value={roleValue({ user: 'jdoe', role }, CAN_ALL, () => {})}>
        <ToolsContext value={new Set(tools)}>
          <MissingContext value={missing}>
            <MemoryRouter>
              <SourceTiles />
            </MemoryRouter>
          </MissingContext>
        </ToolsContext>
      </RoleContext>
    </DataSourceProvider>
  );
}

// The simulator with some tiles replaced, and some reads.
function withTiles(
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

const NOW = Date.UTC(2026, 11, 23, 10);
const MESSAGE = 'invalid parameter "query": parse error';

const NEVER: SourceTile = {
  state: 'unknown',
  text: '',
  version: null,
  asOf: 0,
  refresh: null,
  failure: null,
};

const failure = (kind: ReadFailure['kind']): ReadFailure => ({
  kind,
  message: MESSAGE,
  since: 0,
  count: 2,
  refusedLogin: false,
});

const tile = (name: string) =>
  within(screen.getByRole('list', { name: 'Data sources' }))
    .getAllByRole('listitem')
    .find((li) => li.textContent?.startsWith(name)) as HTMLElement;

describe('the source tiles', () => {
  it('has no "data … ago" line and no version in the tile body', () => {
    mount();
    for (const li of within(screen.getByRole('list', { name: 'Data sources' })).getAllByRole(
      'listitem'
    )) {
      expect(li.textContent).not.toMatch(/\bdata\b.*\bago\b/);
      expect(li.textContent).not.toMatch(/\bv\d+\.\d+/);
    }
  });

  it('says "Updated … ago" in a fresh tile, with the time of the data in its tooltip', () => {
    mount();
    const li = tile('Slurm');
    expect(li.textContent).toMatch(/Updated (just now|\d+ seconds? ago)/);
    const time = li.querySelector('time') as HTMLElement;
    const tip = document.getElementById(time.getAttribute('aria-describedby') as string);
    expect(tip).toHaveAttribute('role', 'tooltip');
    // The tooltip is in the browser's locale: 13:04:56 in one, 1:04:56 PM in another.
    expect(tip?.textContent).toMatch(/\b\d{1,2}:\d\d:\d\d\b/);
  });

  it('says "Stale" and shows no state badge when the data stopped coming in', () => {
    mount(
      withTiles((from) => ({
        operation: { ...from.sources.operation, asOf: from.now - 10 * 60_000 },
      }))
    );
    // The time is its own element, so the badge's text is read whole.
    const badge = within(tile('Operation')).getByText(/^Stale/);
    expect(badge.textContent).toBe('Stale, updated 10 minutes ago');
    expect(within(tile('Operation')).queryByText(/^Updated/)).toBeNull();
    expect(within(tile('Operation')).queryByText('OK')).toBeNull();
  });

  it('is fresh at exactly three refresh periods and stale 1 ms later', () => {
    const at = (age: number) =>
      withTiles((from) => ({
        slurm: { ...from.sources.slurm, asOf: from.now - age, refresh: 30 },
      }));
    const first = mount(at(90_000));
    expect(within(tile('Slurm')).getByText(/^Updated/)).toBeInTheDocument();
    first.unmount();
    mount(at(90_001));
    expect(within(tile('Slurm')).getByText(/^Stale/)).toBeInTheDocument();
  });

  it('says "No data yet", never a date, for a source that never answered', () => {
    mount(
      withTiles(() => ({
        operation: NEVER,
      }))
    );
    const li = tile('Operation');
    expect(within(li).getByText('No data yet')).toBeInTheDocument();
    expect(li.textContent).not.toMatch(/1970|ago|Stale/);
    expect(within(li).queryByText('UNKNOWN')).toBeNull();
  });

  it('says "Not connected yet" for a source that BBUI has no code for, and nothing of its state', () => {
    mount(
      withTiles(() => ({ loki: NEVER })),
      ['loki', 'slurmrestd']
    );
    const li = tile('Loki');
    expect(within(li).getByText('Not connected yet')).toBeInTheDocument();
    expect(li).not.toHaveTextContent(/No data yet|Unknown|OK/);
    expect(screen.getAllByText('Not connected yet')).toHaveLength(1);
  });

  it('counts the events of the packs on the tile of Loki', () => {
    mount();
    expect(tile('Loki')).toHaveTextContent(/(No|\d+) pack events? in 24 h/);
    expect(within(tile('Loki')).getByText('OK')).toBeInTheDocument();
  });

  it('says that Loki is for operators to a viewer, with no state, no failure and no button', () => {
    for (const change of [{}, { failure: failure('down'), asOf: 1 }]) {
      const { unmount } = mount(
        withTiles((from) => ({ loki: { ...from.sources.loki, ...change } })),
        [],
        { role: 'viewer' }
      );
      const li = tile('Loki');
      expect(li).toHaveTextContent(/^LokiFor operators only$/);
      expect(within(li).queryByRole('button')).toBeNull();
      expect(screen.getAllByText('For operators only')).toHaveLength(1);
      unmount();
    }
  });

  it.each([
    ['Not configured', 'a site with no Loki', ['loki'], []],
    ['Not connected yet', 'a site whose Loki BBUI cannot read yet', ['loki'], OPTIONAL_TOOLS],
  ] as const)('says "%s" on %s, to a viewer too', (said, _, missing, tools) => {
    for (const role of ['operator', 'viewer'] as const) {
      const { unmount } = mount(
        withTiles(() => ({ loki: NEVER })),
        missing,
        { role, tools }
      );
      expect(within(tile('Loki')).getByText(said)).toBeInTheDocument();
      expect(tile('Loki')).not.toHaveTextContent(/No data yet|Unknown|OK|operators/);
      unmount();
    }
  });

  describe('when a read has failed', () => {
    beforeEach(() => void vi.useFakeTimers({ now: NOW }));
    afterEach(() => void vi.useRealTimers());
    const failed = (kind: ReadFailure['kind'], over: Partial<SourceTile> = {}) =>
      mount(
        withTiles((from) => ({
          prometheus: {
            ...from.sources.prometheus,
            state: 'unknown',
            text: '3 pending',
            failure: failure(kind),
            ...over,
          },
        }))
      );
    const text = () => tile('Prometheus').querySelector('p')!;

    it('says that the account cannot read a source that refuses it', () => {
      failed('refused');
      expect(text()).toHaveTextContent(/^Your account cannot read Prometheus\.$/);
      expect(text()).toHaveAttribute('title', 'Your account cannot read Prometheus.');
    });

    it('says so of a source that has refused it from the start', () => {
      failed('refused', { asOf: 0, text: '' });
      expect(within(tile('Prometheus')).getByText('No data yet')).toBeInTheDocument();
      expect(text()).toHaveTextContent(/^Your account cannot read Prometheus\.$/);
    });

    it('gives the sentence of the tool for a question it rejects', () => {
      failed('rejected');
      expect(text().textContent).toBe(MESSAGE);
    });

    it.each([
      ['down', 'Does not answer. 3 pending, 2 minutes ago'],
      // Two lines of a narrow tile cut the end: what the tool said, and not the figures.
      ['unreadable', `3 pending, 2 minutes ago. ${MESSAGE}`],
      ['absent', `3 pending, 2 minutes ago. ${MESSAGE}`],
    ] as const)('says that one is %s, and how old its last text is', (kind, said) => {
      failed(kind, { asOf: NOW - 2 * 60_000 });
      expect(text().textContent).toBe(said);
      expect(text()).toHaveAttribute('title', said);
    });

    it.each([
      ['down', ''],
      ['unreadable', MESSAGE],
      ['absent', MESSAGE],
    ] as const)('says what one that is %s from the start answers, if it does', (kind, said) => {
      failed(kind, { asOf: 0, text: '' });
      expect(within(tile('Prometheus')).getByText('No data yet')).toBeInTheDocument();
      expect(text().textContent).toBe(said);
    });

    /** The badge of these words in a tile, which has no other state then. */
    const expectBadge = (name: string, label: string) => {
      const badge = within(tile(name)).getByText(label);
      const icon = badge.previousElementSibling;
      expect(icon).toHaveClass('lucide-triangle-alert');
      expect(icon).toHaveAttribute('aria-hidden', 'true');
      const others = ['OK', 'Unknown', 'No answer', 'Error'].filter((other) => other !== label);
      for (const other of others) expect(within(tile(name)).queryByText(other)).toBeNull();
    };

    it.each([
      ['down', 'No answer'],
      ['unreadable', 'Error'],
      ['absent', 'Error'],
      ['refused', 'Error'],
      ['rejected', 'Error'],
    ] as const)('has a badge on one that is %s: %s', (kind, label) => {
      failed(kind);
      expectBadge('Prometheus', label);
      cleanup();
      failed(kind, { asOf: NOW - 10 * 60_000 });
      expectBadge('Prometheus', label);
      expect(within(tile('Prometheus')).getByText(/^Stale/)).toBeInTheDocument();
      cleanup();
      failed(kind, { asOf: 0, text: '' });
      expectBadge('Prometheus', label);
    });

    it('has no such badge on a tool that BBUI has no code for', () => {
      mount(
        withTiles(() => ({ loki: { ...NEVER, failure: failure('down') } })),
        ['loki']
      );
      expect(within(tile('Loki')).queryByText('No answer')).toBeNull();
    });

    it('has no such badge before the failure counts', () => {
      const once: ReadState = { asOf: NOW, failure: { ...failure('down'), count: 1 } };
      mount(withTiles(() => ({}), { alerts: once }));
      expect(within(tile('Alertmanager')).queryByText('No answer')).toBeNull();
      expect(within(tile('Alertmanager')).getByText('OK')).toBeInTheDocument();
    });

    describe('of Alertmanager', () => {
      /** Its tile, with the failure and the age of the read that is the worst off. */
      const reads = (alerts: Partial<ReadState>, silences: Partial<ReadState>) => {
        const [first, second] = [alerts, silences].map((read) => ({
          asOf: NOW,
          failure: null,
          ...read,
        }));
        const failures = [first, second].flatMap((read) => read.failure ?? []);
        mount(
          withTiles(
            (from) => ({
              alertmanager: {
                ...from.sources.alertmanager,
                state: 'unknown',
                text: '3 firing',
                asOf: Math.min(first.asOf!, second.asOf!),
                failure: failures.sort((a, b) => a.since - b.since)[0],
              },
            }),
            { alerts: first, silences: second }
          )
        );
        return tile('Alertmanager').querySelector('p')!.textContent;
      };
      const old = (kind: ReadFailure['kind']): ReadState => ({
        asOf: NOW - 2 * 60_000,
        failure: failure(kind),
      });

      it('dates the alerts it counts by their own read', () => {
        expect(reads({ ...old('down'), asOf: NOW - 60_000 }, old('down'))).toBe(
          'Does not answer. 3 firing, 1 minute ago'
        );
      });

      it.each(['down', 'unreadable', 'absent'] as const)(
        'does not say that the alerts are old when only the silences are %s',
        (kind) => {
          expect(reads({}, old(kind))).toBe('3 firing');
        }
      );

      it('says why its alerts never came when its silences did', () => {
        const never: ReadState = { asOf: null, failure: failure('down') };
        mount(
          withTiles(
            (from) => ({
              alertmanager: {
                ...from.sources.alertmanager,
                state: 'unknown',
                text: '',
                asOf: NOW,
                failure: never.failure,
              },
            }),
            { alerts: never, silences: { asOf: NOW, failure: null } }
          )
        );
        expect(within(tile('Alertmanager')).queryByText('No data yet')).toBeNull();
        expect(tile('Alertmanager').querySelector('p')!.textContent).toBe(MESSAGE);
      });

      it('says that the account cannot read it when one of the two is refused', () => {
        const REFUSED = 'Your account cannot read Alertmanager.';
        expect(reads({}, old('refused'))).toBe(REFUSED);
        cleanup();
        // The silences have failed for longer, so the tile holds their failure.
        const older = { ...old('down'), failure: { ...failure('down'), since: -1 } };
        expect(reads(old('refused'), older)).toBe(REFUSED);
        expectBadge('Alertmanager', 'Error');
      });

      it('has the badge of the failure its text tells of', () => {
        const silences = { ...old('unreadable'), failure: { ...failure('unreadable'), since: -1 } };
        expect(reads(old('down'), silences)).toMatch(/^Does not answer\./);
        expectBadge('Alertmanager', 'No answer');
        cleanup();
        reads({}, old('down'));
        expectBadge('Alertmanager', 'No answer');
      });
    });
  });

  it("puts a pack's refresh period and version in the info mark after its title", () => {
    mount();
    const slurm = within(tile('Slurm')).getByRole('button', { name: 'About Slurm refresh' });
    expect(slurm).toHaveAccessibleDescription(
      /^Refreshes every 30 s\. Slurm pack \d+\.\d+\.\d+\.$/
    );
    expect(within(tile('Loki')).queryByRole('button', { name: /^About .* refresh$/ })).toBeNull();
  });

  it('has no info mark on a pack that never answered: its refresh period is not known', () => {
    mount(withTiles(() => ({ operation: NEVER })));
    const mark = (pack: string) =>
      within(tile(pack)).queryByRole('button', { name: `About ${pack} refresh` });
    expect(mark('Operation')).toBeNull();
    expect(mark('Slurm')).toBeInTheDocument();
  });

  it("names each pack tile's info mark after its tile", () => {
    mount();
    for (const pack of ['Supervision', 'Operation', 'Slurm']) {
      expect(
        within(tile(pack)).getByRole('button', { name: `About ${pack} refresh` })
      ).toBeInTheDocument();
    }
  });
});
