import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { Blockage } from '../../app/blockage';
import { OPTIONAL_TOOLS, type OptionalTool } from '../../app/mode';
import {
  LoginBlockedContext,
  LoginRefusedContext,
  RoleContext,
  roleValue,
  type Role,
} from '../../app/role';
import { ToolsContext } from '../../app/site';
import { CAN_ALL } from '../../data/fixtures/can';
import type { ReadFailure, Snapshot, SourceTile } from '../../data/model';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { serviceRow, serviceRows, servicesWindow, servicesWord } from './fixtures/services';
import { ServicesLine } from './ServicesLine';

const line = (
  source: DataSource,
  role: Role = 'operator',
  tools: readonly OptionalTool[] = OPTIONAL_TOOLS
) => (
  <DataSourceProvider source={source}>
    <RoleContext value={roleValue({ user: 'jdoe', role }, CAN_ALL, () => {})}>
      <ToolsContext value={new Set(tools)}>
        <MemoryRouter>
          <ServicesLine />
        </MemoryRouter>
      </ToolsContext>
    </RoleContext>
  </DataSourceProvider>
);
const mount = (
  source: DataSource = createSimulatorSource(),
  role?: Role,
  tools?: readonly OptionalTool[]
) => render(line(source, role, tools));

// The simulator with some sources replaced, and some reads.
function withSources(
  change: (from: Snapshot) => Partial<Snapshot['sources']>,
  reads: Partial<Snapshot['reads']> = {},
  more: (from: Snapshot) => Partial<Snapshot> = () => ({})
): DataSource {
  const source = createSimulatorSource();
  let last: { from: Snapshot; to: Snapshot } | null = null;
  return {
    ...source,
    getSnapshot() {
      const from = source.getSnapshot();
      if (last?.from !== from) {
        const sources = { ...from.sources, ...change(from) };
        const to = { ...from, sources, reads: { ...from.reads, ...reads }, ...more(from) };
        last = { from, to };
      }
      return last.to;
    },
  };
}

const NEVER: SourceTile = {
  text: '',
  asOf: 0,
  refresh: null,
  failure: null,
};

const DOWN: ReadFailure = {
  kind: 'down',
  message: 'It does not answer.',
  since: 0,
  count: 2,
  refusedLogin: false,
};

/** The mark of a line, or of the word: the class that colors it. */
const mark = (of: HTMLElement) => of.querySelector('svg')!.getAttribute('class')!;

const ALL = ['Supervision', 'Operation', 'Slurm', 'Alertmanager', 'Prometheus', 'Loki'];

describe('the word of the services', () => {
  it('counts the six while they answer', () => {
    mount();
    expect(servicesWord()).toHaveTextContent(/^6 services OK$/);
    expect(mark(servicesWord())).toContain('text-green');
  });

  it('counts five for a viewer, and on a site without Loki', () => {
    const { unmount } = mount(createSimulatorSource(), 'viewer');
    expect(servicesWord()).toHaveTextContent(/^5 services OK$/);
    unmount();
    mount(createSimulatorSource(), 'operator', []);
    expect(servicesWord()).toHaveTextContent(/^5 services OK$/);
  });

  it('says how many are well, with the mark of the worst', () => {
    const old = (from: Snapshot) => ({
      operation: { ...from.sources.operation, asOf: from.now - 600_000 },
    });
    const { unmount } = mount(withSources(old));
    expect(servicesWord()).toHaveTextContent(/^5 of 6 services OK$/);
    expect(mark(servicesWord())).toContain('text-amber');
    unmount();
    const pending = { asOf: 0, failure: DOWN };
    mount(withSources(old, { pending }));
    expect(servicesWord()).toHaveTextContent(/^4 of 6 services OK$/);
    expect(mark(servicesWord())).toContain('text-red');
  });

  it('says that it is checking until each has answered or failed', () => {
    mount(withSources(() => ({}), { pending: { asOf: null, failure: null } }));
    expect(servicesWord()).toHaveTextContent(/^Checking the services$/);
    expect(serviceRow('Prometheus')).toHaveTextContent('no data yetNo answer yet from Prometheus.');
  });

  it('says what is wrong at once, whatever else it waits for', () => {
    const audit = { asOf: null, failure: null };
    mount(withSources(() => ({}), { pending: { asOf: 0, failure: DOWN }, audit }));
    expect(servicesWord()).toHaveTextContent(/^4 of 6 services OK$/);
    expect(mark(servicesWord())).toContain('text-red');
  });

  it('gives way to the banner of a login that is refused or blocked', () => {
    const source = createSimulatorSource();
    const page = (refused: boolean, blocked: Blockage | null) => (
      <LoginRefusedContext value={refused}>
        <LoginBlockedContext value={blocked}>{line(source)}</LoginBlockedContext>
      </LoginRefusedContext>
    );
    const { rerender } = render(page(true, null));
    expect(screen.queryByRole('button')).toBeNull();
    rerender(page(false, { reason: 'Too many failed logins', until: 0 }));
    expect(screen.queryByRole('button')).toBeNull();
    rerender(page(false, null));
    expect(servicesWord()).toBeVisible();
  });
});

describe('while BBUI itself does not answer', () => {
  const MINUTE = 60_000;
  const silent =
    (onlyErrors = false) =>
    ({ now }: Snapshot) => ({ bbui: { since: now - 5 * MINUTE, failedAt: now, onlyErrors } });

  it('says that the services are not known, in gray', () => {
    mount(withSources(() => ({}), { pending: { asOf: 0, failure: DOWN } }, silent()));
    expect(servicesWord()).toHaveTextContent(/^Services not known$/);
    expect(mark(servicesWord())).toContain('text-(--color-text-muted)');
  });

  it('has the reason in the window, and when each last answered', () => {
    const lastRead = (from: Snapshot) => ({
      ...silent()(from),
      reads: {
        ...from.reads,
        supervisionSummary: { asOf: from.now - 5 * MINUTE, failure: DOWN },
      },
    });
    mount(withSources(() => ({}), {}, lastRead));
    expect(servicesWindow()).toHaveTextContent(
      /^BBUI does not answer, so it cannot say how they are\.Supervision/
    );
    expect(serviceRow('Supervision')).toHaveTextContent(
      /^SupervisionChecks and maintenancesOK 5 min ago$/
    );
    for (const name of ALL) {
      expect(mark(serviceRow(name))).toContain('text-(--color-text-muted)');
    }
  });

  it('says so when it gives only errors', () => {
    mount(withSources(() => ({}), {}, silent(true)));
    expect(servicesWord()).toHaveTextContent(/^Services not known$/);
    expect(servicesWindow()).toHaveTextContent(
      /^BBUI gives only errors, so it cannot say how they are\./
    );
  });

  it('is checking the services once it is back, until each is asked', () => {
    const failure = { ...DOWN, toolSince: null, unsure: true as const };
    mount(withSources(() => ({}), { pending: { asOf: 0, failure } }));
    expect(servicesWord()).toHaveTextContent(/^Checking the services$/);
    expect(servicesWindow()).not.toHaveTextContent('BBUI');
    expect(serviceRow('Prometheus')).toHaveTextContent(/OK .+ ago$/);
  });
});

describe('the window of the services', () => {
  it('has one line for each while all is well: what it gives, and how old it is', () => {
    mount();
    expect(
      serviceRows().map((row) => ALL.find((name) => row.textContent.startsWith(name)))
    ).toEqual(ALL);
    expect(serviceRow('Slurm')).toHaveTextContent(/^SlurmNode states and jobsOK, \d+ s ago$/);
    expect(serviceRow('Loki')).toHaveTextContent(/^LokiLogs, what happenedOK, \d+ s ago$/);
    for (const name of ALL) expect(mark(serviceRow(name))).toContain('text-green');
  });

  it('says what is wrong with one, since when and what it costs', () => {
    const simulated = createSimulatorSource();
    mount(simulated);
    act(() => simulated.director.stopPrometheus(true));
    expect(serviceRow('Prometheus')).toHaveTextContent(
      /down, \d+ sNo charts, no CPU and GPU numbers, and no new alert can fire\. Prometheus .+\.$/
    );
    expect(mark(serviceRow('Prometheus'))).toContain('text-red');
    expect(mark(serviceRow('Loki'))).toContain('text-green');
  });

  it('gives the age of old data', () => {
    mount(
      withSources((from) => ({
        slurm: { ...from.sources.slurm, asOf: from.now - 600_000 },
      }))
    );
    expect(serviceRow('Slurm')).toHaveTextContent(
      /old, 10 minThe node states and the jobs may have changed since\.$/
    );
    expect(mark(serviceRow('Slurm'))).toContain('text-amber');
  });

  it('says that a Slurm pack could not read Slurm', () => {
    const text = 'Slurm not read: sinfo: error: Unable to contact slurm controller';
    mount(withSources((from) => ({ slurm: { ...from.sources.slurm, text } })));
    expect(serviceRow('Slurm')).toHaveTextContent(`${text}.`);
    expect(servicesWord()).toHaveTextContent('5 of 6 services OK');
  });

  it('says why one is not counted', () => {
    const absent = { ...NEVER, failure: { ...DOWN, kind: 'absent' as const } };
    const { unmount } = mount(
      withSources(() => ({ slurm: absent })),
      'viewer'
    );
    expect(servicesWord()).toHaveTextContent('4 services OK');
    expect(serviceRow('Slurm')).toHaveTextContent(/^SlurmNot installed on this site$/);
    expect(serviceRow('Loki')).toHaveTextContent(/^LokiFor operators only$/);
    unmount();
    mount(createSimulatorSource(), 'viewer', []);
    expect(serviceRow('Loki')).toHaveTextContent(/^LokiNot configured on this site$/);
  });

  it('closes on Escape, and gives the focus back to the word', () => {
    mount();
    act(() => servicesWord().focus());
    expect(servicesWindow()).toBeVisible();
    expect(servicesWord()).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(servicesWindow(), { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Services' })).toBeNull();
    expect(servicesWord()).toHaveFocus();
  });
});
