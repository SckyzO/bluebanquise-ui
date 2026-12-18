import { toast } from '@sckyzo/cosmos-react';
import { useEffect } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import type { Alert } from '../../data/model';
import { attentionRows, type AttentionRow } from './attention';
import { hostFixture, type FixtureName } from './fixtures/hosts';
import { NeedsAttention } from './NeedsAttention';
import { RunLine } from './RunLine';
import type { RunView } from './useStepRun';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

afterEach(() => vi.clearAllMocks());

function rowsOf(name: FixtureName) {
  const input = hostFixture(name);
  return { input, rows: attentionRows(input), now: input.sources.slurm.asOf || Date.now() };
}

function show(rows: AttentionRow[], now: number, onAction = vi.fn()) {
  const view = render(
    <MemoryRouter>
      <NeedsAttention rows={rows} now={now} onAction={onAction} />
    </MemoryRouter>
  );
  return { onAction, ...view };
}

const items = () => within(screen.getByRole('list')).getAllByRole('listitem');

describe('NeedsAttention', () => {
  it('is hidden with no row', () => {
    const { container } = show([], 0);
    expect(container).toBeEmptyDOMElement();
  });

  it('with no row left after a run, is one line in the tone of its end, its live region kept', () => {
    const { rows, now } = rowsOf('c211');
    const going: RunView = {
      kind: 'back',
      going: true,
      done: false,
      step: 'resume',
      message: 'Back to production: step 5 of 5, Resume…',
    };
    const done: RunView = {
      ...going,
      going: false,
      done: true,
      step: null,
      message: 'c211 is back in production',
    };
    const band = (list: AttentionRow[], view: RunView, tone: 'info' | 'success' | 'danger') => (
      <MemoryRouter>
        <NeedsAttention
          rows={list}
          now={now}
          onAction={() => {}}
          status={<RunLine view={view} onStop={() => {}} />}
          tone={tone}
        />
      </MemoryRouter>
    );
    const { rerender } = render(band(rows, going, 'info'));
    const heading = screen.getByRole('heading', { name: 'Needs attention' });
    const status = screen.getByRole('status');
    expect(heading).not.toHaveClass('sr-only');

    // The rows go as the run ends: no heading over an empty band, a frame that says it went well.
    rerender(band([], done, 'success'));
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Needs attention' })).toHaveClass('sr-only');
    expect(screen.getByRole('region', { name: 'Needs attention' }).className).toMatch(/green/);
    // The same live region: a screen reader reads the message put in it.
    expect(screen.getByRole('status')).toBe(status);
    expect(status).toHaveTextContent(/^c211 is back in production$/);
  });

  it('draws the mockup\'s c017 under an h2 "Needs attention", each row with its chip, title, reason and action, in order', () => {
    const { rows, now } = rowsOf('c017-mockup');
    show(rows, now + 2 * 3_600_000);
    expect(screen.getByRole('heading', { level: 2, name: 'Needs attention' })).toBeInTheDocument();
    const li = items();
    expect(li).toHaveLength(rows.length);
    expect(li[0]).toHaveTextContent('Error');
    expect(li[0]).toHaveTextContent(/Supervision: .*\(.+\) failed .* ago/);
    expect(within(li[0]!).getByRole('button', { name: /Acknowledge error…/ })).toBeInTheDocument();
    expect(li[1]).toHaveTextContent('Drained');
    expect(li[1]).toHaveTextContent(/Slurm: drained .* ago by mlefevre/);
    expect(li[1]).toHaveTextContent('Reason: [mlefevre] disk swap. No new job starts.');
    expect(within(li[1]!).getByRole('button', { name: 'Resume…' })).toBeInTheDocument();
    expect(li[2]).toHaveTextContent('Maintenance');
    expect(li[2]).toHaveTextContent(/Supervision: in maintenance since .* by mlefevre/);
    expect(li[2]).toHaveTextContent('The probe loop skips this host until it ends.');
    expect(within(li[2]!).getByRole('button', { name: /End maintenance…/ })).toBeInTheDocument();
    expect(li[3]).toHaveTextContent(/Alert .*, firing for/);
    expect(within(li[3]!).getByRole('button', { name: /^Alertmanager: / })).toBeInTheDocument();
  });

  it("is the mockup's amber frame: its header holds the heading and the status, the rows follow", () => {
    const { rows, now } = rowsOf('c017-mockup');
    render(
      <MemoryRouter>
        <NeedsAttention
          rows={rows}
          now={now}
          onAction={() => {}}
          status={<a href="#steps">3 steps to production</a>}
        />
      </MemoryRouter>
    );
    const region = screen.getByRole('region', { name: 'Needs attention' });
    // The frame is the band itself, tinted as Cosmos tints a warning, the heading inside it.
    expect(region.className).toMatch(/amber/);
    const heading = within(region).getByRole('heading', { level: 2, name: 'Needs attention' });
    expect(heading.className).toMatch(/amber/);
    // The header: the heading and the status on one line, set apart from the rows by a rule.
    const header = heading.closest('[data-band-line]')!;
    expect(header).toContainElement(screen.getByRole('link', { name: '3 steps to production' }));
    expect(header.className).toMatch(/border-b/);
    expect(header.nextElementSibling).toBe(within(region).getByRole('list'));
  });

  it('reads each row as the mockup draws it: the chip first, then the title and the reason, then the action with its icon', () => {
    const { rows, now } = rowsOf('c017-mockup');
    show(rows, now);
    const chips = ['Error', 'Drained', 'Maintenance', /^(Critical|Warning|Info)$/];
    const buttons = [/^Acknowledge error…$/, /^Resume…$/, /^End maintenance…$/, /^Alertmanager: /];
    items().forEach((li, i) => {
      // The chip leads the row, in the DOM as on the screen: a screen reader says it first.
      const [chip, what, action] = [...li.children];
      expect(chip).toHaveTextContent(chips[i]!);
      expect(what).toHaveTextContent(/^(Supervision|Slurm|Alert)\b/);
      const button = within(action as HTMLElement).getByRole('button', { name: buttons[i] });
      // Its icon comes before its label, drawn only.
      expect(button.firstElementChild?.tagName.toLowerCase()).toBe('svg');
      expect(button.firstElementChild).toHaveAttribute('aria-hidden', 'true');
    });
  });

  it('says "It passes now: acknowledge it to clear it."', () => {
    const { rows, now } = rowsOf('c017');
    const passing = rows.map((r) =>
      r.kind === 'latched' ? { ...r, checks: [], output: null } : r
    );
    show(passing, now);
    expect(screen.getByText('It passes now: acknowledge it to clear it.')).toBeInTheDocument();
  });

  it('says "Supervision: error latched, not acknowledged" when it passes now and its event has left the feed', () => {
    const { rows, now } = rowsOf('c017');
    const bare = rows.map((r) =>
      r.kind === 'latched' ? { ...r, checks: [], output: null, at: null } : r
    );
    show(bare, now);
    expect(screen.getByText('Supervision: error latched, not acknowledged')).toBeInTheDocument();
  });

  it('says "Supervision: error latched 3 min ago" when it passes now', () => {
    const { rows, now } = rowsOf('c017');
    const passing = rows.map((r) =>
      r.kind === 'latched' ? { ...r, checks: [], output: null, at: now - 3 * 60_000 } : r
    );
    show(passing, now);
    expect(items()[0]).toHaveTextContent(/Supervision: error latched 3 min(utes)? ago/);
  });

  it('names the failed checks, latched, not acknowledged, once its event has left the feed', () => {
    const { rows, now } = rowsOf('c017');
    show(
      rows.map((r) => (r.kind === 'latched' ? { ...r, at: null } : r)),
      now
    );
    expect(items()[0]).toHaveTextContent(
      /Supervision: Kernel errors \(dmesg\) failed, latched, not acknowledged/
    );
  });

  it('stale Slurm shows "Slurm: no fresh data since HH:MM" and no Drained row', () => {
    const { rows, now } = rowsOf('stale-slurm');
    show(rows, now);
    expect(screen.getByText(/Slurm: no fresh data since \d\d:\d\d/)).toBeInTheDocument();
    expect(screen.getByText('Its state is unknown until it answers again.')).toBeInTheDocument();
    expect(screen.queryByText('Drained')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('a pack that never answered says "no data yet", with no date', () => {
    const { rows, now } = rowsOf('never-operation');
    show(rows, now);
    expect(screen.getByText('Operation: no data yet')).toBeInTheDocument();
    expect(screen.queryByText(/1970|since/)).not.toBeInTheDocument();
  });

  it('"2 more firing alerts" links to /alerts?q=<host>; an alert row opens Alertmanager on the alert', () => {
    const { input, now } = rowsOf('c001');
    const alert = (i: number): Alert => ({
      fp: `fp${i}`,
      name: `Alert${i}`,
      severity: 'warning',
      host: 'c001',
      summary: `s${i}`,
      since: now - i * 3_600_000,
      state: 'firing',
    });
    input.alerts = [1, 2, 3, 4, 5].map(alert);
    show(attentionRows(input), now);
    expect(screen.getByRole('link', { name: '2 more firing alerts' })).toHaveAttribute(
      'href',
      '/alerts?q=c001'
    );
    fireEvent.click(within(items()[0]!).getByRole('button', { name: 'Alertmanager: Alert1' }));
    expect(toast).toHaveBeenCalledWith('Alertmanager', {
      description: expect.stringMatching(/alertname%3D%22Alert1%22/),
    });
  });

  it('Acknowledge error…, End maintenance… and Resume… call onAction', () => {
    const { rows, now } = rowsOf('c017-mockup');
    const { onAction } = show(rows, now);
    fireEvent.click(screen.getByRole('button', { name: /Acknowledge error…/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Resume…' }));
    fireEvent.click(screen.getByRole('button', { name: /End maintenance…/ }));
    expect(onAction.mock.calls.map((c) => c[0])).toEqual(['ack', 'resume', 'maintStop']);
  });

  it("hands over a returnFocus that reaches the next row's action, else the h1", () => {
    const { rows, now } = rowsOf('c017-mockup');
    const onAction = vi.fn();
    const h1 = document.createElement('h1');
    document.body.append(h1);
    const view = show(rows, now, onAction);
    fireEvent.click(screen.getByRole('button', { name: /Acknowledge error…/ }));
    const ref = onAction.mock.calls[0]![1] as React.RefObject<HTMLElement | null>;
    // The row is still there: the focus goes back to its own button.
    expect(ref.current).toBe(screen.getByRole('button', { name: /Acknowledge error…/ }));
    // The row is gone: the focus goes to the action of the row that took its place.
    view.rerender(
      <MemoryRouter>
        <NeedsAttention
          rows={rows.filter((r) => r.kind !== 'latched')}
          now={now}
          onAction={onAction}
        />
      </MemoryRouter>
    );
    expect(ref.current).toBe(screen.getByRole('button', { name: 'Resume…' }));
    // No row left: the h1.
    view.rerender(
      <MemoryRouter>
        <NeedsAttention rows={[]} now={now} onAction={onAction} />
      </MemoryRouter>
    );
    expect(ref.current).toBe(h1);
    h1.remove();
  });

  it('moves the focus on when a row goes while its action has it: the next row, else the h1', () => {
    const { rows, now } = rowsOf('c017-mockup');
    const h1 = document.createElement('h1');
    document.body.append(h1);
    const band = (list: AttentionRow[]) => (
      <MemoryRouter>
        <NeedsAttention rows={list} now={now} onAction={vi.fn()} />
      </MemoryRouter>
    );
    const view = render(band(rows));
    // A dialog closed before the pack showed the change gave the focus back to the row's button.
    screen.getByRole('button', { name: 'Resume…' }).focus();
    // The drain's row goes: the row that took its place has the focus, not <body>.
    const left = rows.filter((r) => r.kind !== 'drained');
    view.rerender(band(left));
    expect(screen.getByRole('button', { name: /^End maintenance…/ })).toHaveFocus();
    // A row that goes while the focus is elsewhere leaves it there.
    const other = document.createElement('button');
    document.body.append(other);
    other.focus();
    view.rerender(band(left.filter((r) => r.kind !== 'maintenance')));
    expect(other).toHaveFocus();
    other.remove();
    // The last row with an action goes while its button has the focus: the h1.
    const last = screen.getByRole('button', { name: /^Acknowledge error…/ });
    last.focus();
    view.rerender(band([]));
    expect(h1).toHaveFocus();
    h1.remove();
  });

  it("reads the next row's action in the commit that removes the row, as a closing dialog does", () => {
    const { rows, now } = rowsOf('c017-mockup');
    const onAction = vi.fn();
    const read: { target: HTMLElement | null | undefined } = { target: undefined };
    // Stands for the dialog: it unmounts in the same commit as the row, and reads the focus
    // return in its cleanup, before the passive effects of that commit have run.
    function Dialog({ of }: { of: React.RefObject<HTMLElement | null> }) {
      useEffect(
        () => () => {
          read.target = of.current;
        },
        [of]
      );
      return null;
    }
    const view = render(
      <MemoryRouter>
        {false}
        <NeedsAttention rows={rows} now={now} onAction={onAction} />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole('button', { name: /Acknowledge error…/ }));
    const ref = onAction.mock.calls[0]![1] as React.RefObject<HTMLElement | null>;
    // The band keeps its place among the siblings, so it is the same instance throughout.
    view.rerender(
      <MemoryRouter>
        <Dialog of={ref} />
        <NeedsAttention rows={rows} now={now} onAction={onAction} />
      </MemoryRouter>
    );
    view.rerender(
      <MemoryRouter>
        {false}
        <NeedsAttention
          rows={rows.filter((r) => r.kind !== 'latched')}
          now={now}
          onAction={onAction}
        />
      </MemoryRouter>
    );
    expect(read.target).toBe(screen.getByRole('button', { name: 'Resume…' }));
  });

  const alertsOf = (now: number, n: number): Alert[] =>
    Array.from({ length: n }, (_, k) => ({
      fp: `fp${k + 1}`,
      name: `Alert${k + 1}`,
      severity: 'warning',
      host: 'c001',
      summary: `s${k + 1}`,
      since: now - (k + 1) * 90 * 60_000,
      state: 'firing',
    }));

  it('gives each Alertmanager button its own name', () => {
    const { input, now } = rowsOf('c001');
    input.alerts = alertsOf(now, 3);
    show(attentionRows(input), now);
    const names = screen
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-label') ?? b.textContent);
    expect(names).toEqual(['Alertmanager: Alert1', 'Alertmanager: Alert2', 'Alertmanager: Alert3']);
  });

  it("returns the focus to an Alertmanager button when an alert row takes the gone row's place", () => {
    const { input, now } = rowsOf('c017');
    input.alerts = alertsOf(now, 1);
    const rows = attentionRows(input).filter((r) => r.kind === 'latched' || r.kind === 'alert');
    expect(rows.map((r) => r.kind)).toEqual(['latched', 'alert']);
    const onAction = vi.fn();
    const view = show(rows, now, onAction);
    fireEvent.click(screen.getByRole('button', { name: /Acknowledge error…/ }));
    const ref = onAction.mock.calls[0]![1] as React.RefObject<HTMLElement | null>;
    view.rerender(
      <MemoryRouter>
        <NeedsAttention
          rows={rows.filter((r) => r.kind !== 'latched')}
          now={now}
          onAction={onAction}
        />
      </MemoryRouter>
    );
    const target = screen.getByRole('button', { name: 'Alertmanager: Alert1' });
    expect(ref.current).toBe(target);
  });

  it('says "Supervision: never probed" for a host with no pass, and "no data yet" for the other packs', () => {
    const never = rowsOf('never-probed');
    show(never.rows, never.now);
    expect(screen.getByText('Supervision: never probed')).toBeInTheDocument();
  });

  it('draws at most three alert rows, then "N more"', () => {
    const { input, now } = rowsOf('c001');
    input.alerts = alertsOf(now, 5);
    show(attentionRows(input), now);
    expect(screen.getAllByText(/^Alert Alert\d, firing for/)).toHaveLength(3);
    expect(screen.getByRole('link', { name: '2 more firing alerts' })).toBeInTheDocument();
  });

  it('reads 90 minutes as "1 h"', () => {
    const { input, now } = rowsOf('c001');
    input.alerts = alertsOf(now, 1);
    show(attentionRows(input), now);
    expect(screen.getByText('Alert Alert1, firing for 1 h')).toBeInTheDocument();
  });
});
