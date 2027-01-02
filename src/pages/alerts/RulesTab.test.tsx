import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { RoleContext, roleValue, type Role } from '../../app/role';
import { filterInput } from '../../app/shortcuts';
import { CAN_ALL } from '../../data/fixtures/can';
import type { Alert, AlertRule, ReadFailure, RuleAlert, Snapshot } from '../../data/model';
import { NO_PART, type Part } from '../../data/normalize/parts';
import { DataSourceProvider } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { createWorld } from '../../sim/world';
import { setWindowWidth } from '../../test-window';
import { RulesTab } from './RulesTab';

const NOW = Date.UTC(2026, 11, 24, 12);

const rule = (name: string, over: Partial<AlertRule> = {}): AlertRule => ({
  name,
  severity: 'warning',
  query: 'ipmi_up == 0',
  forMs: 300_000,
  keepFiringMs: 0,
  evaluated: true,
  error: null,
  condition: { measure: 'ipmi_up', op: '==', value: 0 },
  ignored: false,
  ...over,
});
const alert = (name: string, host: string | null, over: Partial<RuleAlert> = {}): RuleAlert => ({
  name,
  severity: 'warning',
  host,
  state: 'firing',
  activeAt: NOW - 600_000,
  keepFiringSince: null,
  ignored: false,
  labels: { alertname: name },
  ...over,
});
/** The same, as Alertmanager has it. */
const am = (name: string, host: string, state: Alert['state']): Alert => ({
  fp: `${name}-${host}`,
  name,
  severity: 'warning',
  host,
  summary: '',
  since: NOW,
  state,
  labels: {},
});
const answered = (data: AlertRule[], at = NOW - 20_000): Part<AlertRule[]> => ({
  data,
  at,
  failure: null,
});
const failure = (over: Partial<ReadFailure> = {}): ReadFailure => ({
  kind: 'down',
  message: 'Prometheus does not answer.',
  since: NOW - 60_000,
  count: 2,
  refusedLogin: false,
  ...over,
});

function Where() {
  const { search } = useLocation();
  return <output data-testid="search">{search}</output>;
}

const demo = createSimulatorSource(createWorld(NOW));
const DEMO_RULES = demo.rules.get().data!;

/** The tab at rest, on the demo's rules and snapshot unless told otherwise. */
function open(
  rules: Part<AlertRule[]> = answered(DEMO_RULES),
  over: Partial<Snapshot> = {},
  url = '/alerts?tab=rules',
  role: Role = 'operator'
) {
  let snapshot: Snapshot = { ...demo.getSnapshot(), ...over };
  const listeners = new Set<() => void>();
  const source = {
    ...demo,
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const onRetry = vi.fn();
  const { unmount } = render(
    <DataSourceProvider source={source}>
      <MemoryRouter initialEntries={[url]}>
        <RoleContext value={roleValue({ user: 'jdoe', role }, CAN_ALL, () => {})}>
          <RulesTab rules={rules} onRetry={onRetry} />
        </RoleContext>
        <Where />
      </MemoryRouter>
    </DataSourceProvider>
  );
  return {
    onRetry,
    unmount,
    publish: (next: Partial<Snapshot>) =>
      act(() => {
        snapshot = { ...snapshot, ...next };
        for (const listener of listeners) listener();
      }),
  };
}

const SILENT = { asOf: 0 };
/** What the snapshot is when Prometheus has not given its alerts. */
const unknownAlerts = (): Partial<Snapshot> => {
  const { sources } = demo.getSnapshot();
  return { sources: { ...sources, prometheus: { ...sources.prometheus, ...SILENT } } };
};

const bodyRows = () =>
  screen.queryAllByRole('row').filter((row) => within(row).queryAllByRole('cell').length > 1);
const cells = (row: HTMLElement) => within(row).getAllByRole('cell');
const nameOf = (row: HTMLElement) => cells(row)[0]!.querySelector('span')!.textContent!;
const names = () => bodyRows().map(nameOf);
/** What the row of a rule says under a column. */
const cell = (name: string, column: string) => {
  const at = screen.getAllByRole('columnheader').findIndex((h) => h.textContent === column);
  return cells(bodyRows().find((row) => nameOf(row) === name)!)[at]!;
};
const now = (name: string) => cell(name, 'Now');
const chip = (name: string | RegExp) => screen.getByRole('button', { name });
const chips = () =>
  within(screen.getByRole('group', { name: 'Rules' }))
    .getAllByRole('button')
    .map((b) => b.textContent);
const search = (value: string) =>
  fireEvent.change(screen.getByRole('textbox', { name: /^(Search the|Filter alerts)/ }), {
    target: { value },
  });
const url = () => screen.getByTestId('search').textContent;
const sortOn = (column: string) => fireEvent.click(screen.getByRole('button', { name: column }));

describe('the rows', () => {
  it('are the 14 names of the demo, what fires first', () => {
    open();
    expect(screen.getByRole('table', { name: 'Rules' })).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Rule',
      'Now',
      'Nodes',
      'Fires after',
      'Then held',
      'Thresholds',
      'Measure',
    ]);
    expect(names()).toHaveLength(14);
    expect(names().slice(0, 2)).toEqual(['BlueBanquiseHostError', 'NodeDown']);
  });

  it('say the thresholds, the measure and the chart of a rule of two severities', () => {
    open();
    expect(cell('HostOutOfMemory', 'Rule')).toHaveTextContent(
      /^HostOutOfMemoryOn the host's Memory used chart$/
    );
    expect(cell('HostPhysicalComponentTooHot', 'Rule')).toHaveTextContent(
      "On the host's Temperature chart"
    );
    expect(cell('NodeDown', 'Rule')).toHaveTextContent(/^NodeDown$/);
    expect(cell('HostOutOfMemory', 'Thresholds')).toHaveTextContent(/^Warning< 10Critical< 5$/);
    expect(cell('HostOutOfMemory', 'Measure')).toHaveTextContent(
      /^instance:node_memory_available:percent\{job!~"fn_\(compute\|bigmem\|gpu\)_node_exporter"\}$/
    );
    expect(cell('SlurmNodesDrainedLong', 'Thresholds')).toHaveTextContent(/^Info> 0$/);
  });

  it('say the severity alone and the whole expression of a rule in another form', () => {
    open();
    expect(cell('HostInstanceFlapping', 'Thresholds')).toHaveTextContent(/^Warning$/);
    expect(cell('HostInstanceFlapping', 'Measure')).toHaveTextContent(
      'changes(up[30m]) > 4 and (time() - node_boot_time_seconds > 600)'
    );
  });

  it('give each expression its line when the severities do not measure the same', () => {
    const critical = { measure: 'up', op: '==', value: 0 } as const;
    open(answered([rule('Bmc'), rule('Bmc', { severity: 'critical', condition: critical })]));
    const lines = within(cell('Bmc', 'Measure')).getAllByRole('listitem');
    expect(lines.map((l) => l.textContent)).toEqual(['ipmi_up', 'up']);
  });

  it('say the two delays', () => {
    open(
      answered([
        ...DEMO_RULES,
        rule('Slow'),
        rule('Slow', { severity: 'critical', forMs: 600_000, keepFiringMs: 60_000 }),
      ])
    );
    const delays = (name: string) =>
      ['Fires after', 'Then held'].map((column) => cell(name, column).textContent);
    expect(delays('NodeHighLoad')).toEqual(['5 min', '10 min']);
    expect(delays('SlurmNodesDrainedLong')).toEqual(['At once', '—no']);
    expect(delays('Slow')).toEqual(['5 min, critical 10 min', 'No, critical 1 min']);
  });
});

describe('Now', () => {
  const list = (...ruleAlerts: RuleAlert[]) => ({ ruleAlerts, alerts: [] as Alert[] });

  it('counts the alerts of a state and folds their hosts', () => {
    open(answered(['Fires', 'Waits', 'Hushed', 'Behind', 'Calm'].map((name) => rule(name))), {
      ruleAlerts: [
        ...['c017', 'c145', 'c330', 'io07'].map((host) => alert('Fires', host)),
        alert('Waits', 'mg1', { state: 'pending' }),
        alert('Hushed', 'svc4'),
        alert('Behind', 'c001'),
      ],
      alerts: [am('Hushed', 'svc4', 'silenced'), am('Behind', 'c001', 'inhibited')],
    });
    const said = (name: string) => [now(name), cell(name, 'Nodes')].map((c) => c.textContent);
    expect(said('Fires')).toEqual(['Alerts of Fires: 4 firing', 'c[017,145,330],io07']);
    expect(said('Waits')).toEqual(['Alerts of Waits: 1 pending', 'mg1']);
    expect(said('Hushed')).toEqual(['Alerts of Hushed: 1 silenced', 'svc4']);
    expect(said('Behind')).toEqual(['Alerts of Behind: 1 inhibited', 'c001']);
    expect(said('Calm')).toEqual(['Quiet', '']);
    // The nodes open their own page or list.
    expect(within(cell('Fires', 'Nodes')).getByRole('link')).toHaveAttribute(
      'href',
      '/hosts?nodes=c%5B017%2C145%2C330%5D%2Cio07'
    );
  });

  it('opens the page of a node for whoever can read it, and the list of several for a viewer', () => {
    const alerts = list(alert('One', 'c017'), alert('Two', 'c017'), alert('Two', 'c018'));
    const { unmount } = open(answered([rule('One'), rule('Two')]), alerts);
    const nodes = (name: string) => within(cell(name, 'Nodes')).queryByRole('link');
    expect(nodes('One')).toHaveAttribute('href', '/hosts/c017');
    unmount();
    open(answered([rule('One'), rule('Two')]), alerts, undefined, 'viewer');
    expect(nodes('One')).toBeNull();
    expect(nodes('Two')).toHaveAttribute('href', '/hosts?nodes=c%5B017-018%5D');
  });

  it('has the nodes under the count, in its link, in a window under 1600 px', () => {
    setWindowWidth(1440);
    open(
      answered([rule('Fires'), rule('Both')]),
      list(
        ...['c017', 'c145', 'c330', 'io07'].map((host) => alert('Fires', host)),
        alert('Both', null),
        alert('Both', 'c017')
      )
    );
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Rule',
      'Now',
      'Fires after',
      'Then held',
      'Thresholds',
      'Measure',
    ]);
    expect(now('Fires')).toHaveTextContent('4 firing c[017,145,330],io07');
    expect(now('Both')).toHaveTextContent('2 firing c017, whole cluster');
    expect(
      screen.getByRole('link', { name: 'Alerts of Fires: 4 firing c[017,145,330],io07' })
    ).toHaveAttribute('href', '/alerts?q=Fires');
    // A line ends between two names, never inside one.
    const nodes = now('Fires').querySelector('.font-mono')!;
    expect(nodes.innerHTML).toBe('c[017,145,330],<wbr>io07');
    // Blue is for nodes: the whole cluster has no page.
    expect(within(now('Both')).getByText('c017')).toHaveClass('text-brand-600');
    expect(within(now('Both')).getByText(/whole cluster$/)).not.toHaveClass('text-brand-600');
  });

  it('says "whole cluster" for the alerts with no host, beside those that have one', () => {
    open(
      answered([rule('Cluster'), rule('Both')]),
      list(alert('Cluster', null), alert('Both', null), alert('Both', 'c017'))
    );
    expect(cell('Cluster', 'Nodes')).toHaveTextContent(/^whole cluster$/);
    expect(now('Both')).toHaveTextContent(/2 firing$/);
    expect(cell('Both', 'Nodes')).toHaveTextContent(/^c017, whole cluster$/);
  });

  it('leads to the alerts, by a link that says of which rule', () => {
    open(answered([rule('A&B'), rule('Calm')]), list(alert('A&B', 'c017')));
    const link = within(now('A&B')).getByRole('link', { name: 'Alerts of A&B: 1 firing' });
    expect(within(bodyRows()[1]!).queryByRole('link')).toBeNull();
    expect(link).toHaveAttribute('href', '/alerts?q=A%26B');
  });

  it('says that BBUI ignores the alerts, with no link to a list that does not have them', () => {
    open(answered([rule('Watchdog')]), list(alert('Watchdog', null, { ignored: true })));
    expect(now('Watchdog')).toHaveTextContent(/^Ignored by BBUI$/);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('is unknown, and Firing now counts nothing, without the alerts of Prometheus', () => {
    open(answered([rule('Calm'), rule('Fires')]), {
      ...list(alert('Fires', 'c017')),
      ...unknownAlerts(),
    });
    expect(now('Calm')).toHaveTextContent(/^Unknown$/);
    expect(now('Fires')).toHaveTextContent('1 firing');
    expect(chips()).toEqual(['All (2)', 'Firing now', 'Critical (0)', 'Warning (2)', 'Info (0)']);
  });

  it("gives Prometheus's message of a rule in error, on keyboard focus too", () => {
    open(answered([rule('Broken', { error: 'many-to-many matching not allowed' })]), list());
    const error = within(now('Broken')).getByText('Error');
    // Looked up each time: it is another element once open.
    const tooltip = () => document.getElementById(error.getAttribute('aria-describedby')!)!;
    expect(tooltip()).toHaveTextContent(/^many-to-many matching not allowed$/);
    expect(tooltip()).toHaveClass('opacity-0');
    expect(error).toHaveAttribute('tabindex', '0');
    act(() => error.focus());
    expect(tooltip()).toHaveClass('opacity-100');
  });
});

describe('the chips', () => {
  it('count the rows and keep one kind at a time, in the address', () => {
    open();
    expect(chips()).toEqual([
      'All (14)',
      'Firing now (6)',
      'Critical (7)',
      'Warning (9)',
      'Info (1)',
    ]);
    expect(chip('All (14)')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(chip('Info (1)'));
    expect(names()).toEqual(['SlurmNodesDrainedLong']);
    expect(url()).toBe('?tab=rules&rule=info');
    expect(chip('Info (1)')).toHaveAttribute('aria-pressed', 'true');
    expect(chip('All (14)')).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(chip('Firing now (6)'));
    expect(names()).toHaveLength(6);
    expect(url()).toBe('?tab=rules&rule=firing');
    // The pressed one, again, lets go.
    fireEvent.click(chip('Firing now (6)'));
    expect(names()).toHaveLength(14);
    expect(url()).toBe('?tab=rules');
  });

  it('come back from the address, with the search', () => {
    open(undefined, {}, '/alerts?tab=rules&rule=critical&q=memory');
    expect(chip('Critical (7)')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('textbox', { name: /^(Search the|Filter alerts)/ })).toHaveValue(
      'memory'
    );
    expect(names()).toEqual(['HostOutOfMemory', 'HostSwapUsageHigh']);
  });

  it('are All for a value nobody knows', () => {
    open(undefined, {}, '/alerts?tab=rules&rule=bogus');
    expect(chip('All (14)')).toHaveAttribute('aria-pressed', 'true');
    expect(names()).toHaveLength(14);
  });
});

describe('the search', () => {
  it('looks in the names and the measures, and leaves the counts of the chips', () => {
    open();
    search('OOMKILLS');
    expect(names()).toEqual(['HostOomKillsDetected']);
    expect(url()).toBe('?tab=rules&q=OOMKILLS');
    search('lustre_ost');
    expect(names()).toEqual(['LustreOSTSpaceLow']);
    expect(chip('All (14)')).toBeInTheDocument();
    search('');
    expect(url()).toBe('?tab=rules');
  });

  it('is the filter the / key reaches', () => {
    open();
    expect(filterInput()).toBe(
      screen.getByRole('textbox', { name: /^(Search the|Filter alerts)/ })
    );
    expect(filterInput()).toHaveAttribute('placeholder', 'Search rules and measures…');
  });
});

describe('when nothing matches', () => {
  const calm = () => answered([rule('Calm')]);
  it.each([
    ['the chip', 'rule=firing'],
    ['the search', 'q=nothing'],
    ['both', 'rule=firing&q=nothing'],
  ])('because of %s, says so and clears it', (_, filter) => {
    open(calm(), { ruleAlerts: [], alerts: [] }, `/alerts?tab=rules&${filter}`);
    expect(screen.getByText('No rule matches.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(names()).toEqual(['Calm']);
    expect(url()).toBe('?tab=rules');
  });

  it('says that Prometheus has no rule, with nothing to clear', () => {
    open(answered([]));
    expect(screen.getByText('Prometheus runs no alert rule.')).toBeInTheDocument();
    expect(screen.queryByText('No rule matches.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull();
  });

  it('says the same with a filter in the address', () => {
    open(answered([]), {}, '/alerts?tab=rules&rule=firing');
    expect(screen.getByText('Prometheus runs no alert rule.')).toBeInTheDocument();
    expect(screen.queryByText('No rule matches.')).toBeNull();
  });
});

describe('Firing now', () => {
  const URL = '/alerts?tab=rules&rule=firing';
  const UNSURE = 'BBUI does not know which rules fire.';
  const none = { ruleAlerts: [] as RuleAlert[], alerts: [] as Alert[] };

  it('does not say that no rule fires without the alerts of Prometheus', () => {
    open(answered([rule('Calm')]), { ...none, ...unknownAlerts() }, URL);
    expect(screen.getByText(UNSURE)).toBeInTheDocument();
    const why = "It has no recent answer about Prometheus's alerts.";
    expect(screen.getByText(why)).toBeInTheDocument();
    expect(screen.queryByText('No rule matches.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(now('Calm')).toHaveTextContent(/^Unknown$/);
    expect(url()).toBe('?tab=rules');
  });

  it('nor while Prometheus has not evaluated one of its rules', () => {
    open(answered([rule('Calm'), rule('Unread', { evaluated: false })]), none);
    expect(chips()[1]).toBe('Firing now');
    fireEvent.click(chip('Firing now'));
    expect(url()).toBe('?tab=rules&rule=firing');
    expect(screen.getByText(UNSURE)).toBeInTheDocument();
    const why = 'Prometheus has not evaluated every rule yet.';
    expect(screen.getByText(why)).toBeInTheDocument();
    expect(screen.queryByText('No rule matches.')).toBeNull();
  });

  it('nor when another word hides a rule not evaluated yet, unless the site ignores it', () => {
    const unread = rule('Broken', { evaluated: false });
    const rules = (over: Partial<AlertRule>) =>
      answered([rule('Broken', { error: 'many-to-many' }), { ...unread, ...over }]);
    const { unmount } = open(rules({}), none, URL);
    expect(chips()[1]).toBe('Firing now');
    expect(screen.getByText(UNSURE)).toBeInTheDocument();
    unmount();
    open(rules({ ignored: true }), none, URL);
    expect(chips()[1]).toBe('Firing now (0)');
    expect(screen.getByText('No rule matches.')).toBeInTheDocument();
  });

  it('has a rule in error whose alert still fires, which says "Error"', () => {
    const rules = ['Calm', 'Broken'].map((name) => rule(name, { error: 'many-to-many' }));
    open(answered(rules), { ruleAlerts: [alert('Broken', 'c017')], alerts: [] }, URL);
    expect(chips()[1]).toBe('Firing now (1)');
    expect(names()).toEqual(['Broken']);
    expect(within(now('Broken')).getByText('Error')).toBeInTheDocument();
  });

  it('shows what is known to fire, with no count, while another rule is unknown', () => {
    const rules = [rule('Fires'), rule('Unread', { evaluated: false })];
    open(answered(rules), { ruleAlerts: [alert('Fires', 'c017')], alerts: [] }, URL);
    expect(chips()[1]).toBe('Firing now');
    expect(names()).toEqual(['Fires']);
    // Here the search is what hides the row.
    search('nothing');
    expect(screen.getByText('No rule matches.')).toBeInTheDocument();
    expect(screen.queryByText(UNSURE)).toBeNull();
  });
});

describe('the sort', () => {
  it('orders by name, or by what needs a look first', () => {
    open(
      answered([
        rule('Ignored', { ignored: true }),
        rule('Quiet'),
        rule('Unread', { evaluated: false }),
        ...['Behind', 'Hushed', 'Waits', 'Fires'].map((name) => rule(name)),
        rule('Broken', { error: 'bad' }),
        rule('BrokenFires', { error: 'bad' }),
      ]),
      {
        ruleAlerts: [
          alert('Behind', 'c1'),
          alert('Hushed', 'c1'),
          alert('Waits', 'c1', { state: 'pending' }),
          alert('Fires', 'c1'),
          alert('BrokenFires', 'c1'),
        ],
        alerts: [am('Behind', 'c1', 'inhibited'), am('Hushed', 'c1', 'silenced')],
      }
    );
    const given = names();
    expect(given.slice(0, 3)).toEqual(['BrokenFires', 'Fires', 'Broken']);
    sortOn('Now');
    expect(names()).toEqual([
      'BrokenFires',
      'Fires',
      'Broken',
      'Waits',
      'Hushed',
      'Behind',
      'Ignored',
      'Unread',
      'Quiet',
    ]);
    sortOn('Rule');
    expect(names()).toEqual([...given].sort());
    sortOn('Rule');
    sortOn('Rule');
    expect(names()).toEqual(given);
  });

  it('orders by the time under Fires after, and by nothing else', () => {
    open(
      answered([
        rule('Middle', { forMs: 60_000 }),
        rule('Long', { forMs: 3_600_000 }),
        rule('AtOnce', { forMs: 0 }),
      ])
    );
    sortOn('Fires after');
    expect(names()).toEqual(['AtOnce', 'Middle', 'Long']);
    expect(
      within(screen.getByRole('table'))
        .getAllByRole('button')
        .map((b) => b.textContent)
    ).toEqual(['Rule', 'Now', 'Fires after']);
  });
});

describe('the read', () => {
  it('has its age, which moves with the snapshot, and the note', () => {
    const { publish } = open(answered(DEMO_RULES, NOW - 20_000), { now: NOW });
    expect(screen.getByText('Read from Prometheus 20 seconds ago')).toBeInTheDocument();
    publish({ now: NOW + 40_000 });
    expect(screen.getByText('Read from Prometheus 1 minute ago')).toBeInTheDocument();
    expect(
      screen.getByText(
        'The alert rules Prometheus runs, read only. A rule fires once its condition has held for the time under “Fires after”. “Then held” is how long it stays firing after the condition ends, so that an alert does not come and go.'
      )
    ).toBeInTheDocument();
  });

  it('shows the loading table before the first answer, and counts nothing', () => {
    open(NO_PART);
    expect(screen.getByRole('table')).toHaveAttribute('aria-busy', 'true');
    expect(chips()).toEqual(['All', 'Firing now', 'Critical', 'Warning', 'Info']);
    expect(screen.queryByText(/^Read from Prometheus/)).toBeNull();
    expect(screen.queryByText('Prometheus runs no alert rule.')).toBeNull();
  });

  it('that never answered shows the message at the first failure, and Retry asks again', () => {
    const { onRetry } = open({ data: null, at: null, failure: failure({ count: 1 }) });
    expect(screen.getByText('Could not read the alert rules')).toBeInTheDocument();
    expect(screen.getByText('Prometheus does not answer.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    expect(chips()).toEqual(['All', 'Firing now', 'Critical', 'Warning', 'Info']);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('that answered, then failed twice, keeps the rows with their age and says why', () => {
    open({ ...answered(DEMO_RULES, NOW - 180_000), failure: failure() }, { now: NOW });
    expect(names()).toHaveLength(14);
    expect(screen.getByText('Read from Prometheus 3 minutes ago')).toBeInTheDocument();
    expect(screen.getByText('Could not refresh: Prometheus does not answer.')).toBeInTheDocument();
  });

  it('that missed one answer says nothing yet', () => {
    open({ ...answered(DEMO_RULES), failure: failure({ count: 1 }) });
    expect(screen.queryByText(/^Could not refresh/)).toBeNull();
  });

  it('says nothing either while BBUI, which failed, has not asked Prometheus again', () => {
    open({ ...answered(DEMO_RULES), failure: failure({ unsure: true }) });
    expect(screen.queryByText(/^Could not refresh/)).toBeNull();
  });
});

describe('on a phone', () => {
  const card = (name: string) =>
    within(screen.getByRole('list', { name: 'Rules' }))
      .getAllByRole('listitem')
      .find((li) => li.dataset.rowKey === name)!;

  it('a rule is its name and its count, its thresholds and its delays, and its whole measure', () => {
    setWindowWidth(390);
    open(
      answered([
        ...DEMO_RULES,
        rule('Bare', { condition: null, forMs: 0 }),
        rule('Slow'),
        rule('Slow', { severity: 'critical', forMs: 600_000, keepFiringMs: 60_000 }),
      ]),
      { ruleAlerts: ['c017', 'c145'].map((host) => alert('HostOutOfMemory', host)), alerts: [] }
    );
    const measure =
      'instance:node_memory_available:percent{job!~"fn_(compute|bigmem|gpu)_node_exporter"}';
    expect(card('HostOutOfMemory').textContent).toBe(
      `HostOutOfMemoryAlerts of HostOutOfMemory: 2 firingWarning < 10, Critical < 5 · after 5 min${measure}`
    );
    expect(within(card('HostOutOfMemory')).getByRole('link')).toHaveAttribute(
      'href',
      '/alerts?q=HostOutOfMemory'
    );
    // Never cut, however long, the name included.
    expect(
      within(card('HostOutOfMemory')).getByText('HostOutOfMemory').closest('.truncate')
    ).toBeNull();
    expect(within(card('HostOutOfMemory')).getByText(measure).closest('.truncate')).toBeNull();
    expect(card('NodeHighLoad')).toHaveTextContent('after 5 min, then held 10 min');
    expect(card('Bare')).toHaveTextContent('Warning · at onceipmi_up == 0');
    // Nor are the delays: a rule's card opens nothing.
    const delays = within(card('Slow')).getByText(
      /after 5 min, critical 10 min, then held critical 1 min$/
    );
    expect(delays.closest('.truncate')).toBeNull();
  });
});
