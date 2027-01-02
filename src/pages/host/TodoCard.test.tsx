import { AlertBanner, Button, type ButtonProps } from '@sckyzo/cosmos-react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { CirclePause } from 'lucide-react';
import { createRef, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_PREFERENCES } from '../../app/preferences';
import { DEFAULT_APPEARANCE } from '../../app/appearance';
import { RoleContext, roleValue, type RoleValue } from '../../app/role';
import { CAN_ALL, CAN_NOTHING } from '../../data/fixtures/can';
import type { Can } from '../../data/source';
import { PreferencesContext } from '../../app/preferencesContext';
import { checkShort } from '../../data/checks';
import { DataSourceProvider, type DataSource } from '../../data/source';
import {
  hostFixture,
  storeUnread,
  type FixtureName,
  type WholeInput,
} from '../../data/fixtures/hosts';
import type { ProbeResult } from '../../data/model';
import { productionSteps, type HostInput, type ProductionStep } from '../../data/production';
import { TodoCard } from './TodoCard';
import type { RunView } from './useStepRun';

const operator = (can: Can) => roleValue({ user: 'jdoe', role: 'operator' }, can, null);

// The zone is UTC, so "since HH:MM UTC" does not depend on the machine.
function InUtc({
  now,
  who = operator(CAN_ALL),
  children,
}: {
  now: number;
  who?: RoleValue;
  children: ReactNode;
}) {
  const source = {
    subscribe: () => () => {},
    getSnapshot: () => ({ now }),
  } as unknown as DataSource;
  return (
    <RoleContext value={who}>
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
    </RoleContext>
  );
}

const MIN = 60_000;

/** A run going, as the page's view of it. */
type CardRun = { kind: 'back' | 'takeOut'; step: RunView['step'] } | null;
const viewOf = (run: CardRun): RunView | null =>
  run === null
    ? null
    : { kind: run.kind, going: true, done: false, step: run.step, message: `${run.kind} runs` };

function show(
  name: FixtureName,
  opts: {
    steps?: ProductionStep[];
    running?: CardRun;
    /** A run that has ended: its last status. */
    ended?: RunView;
    now?: number;
    input?: HostInput;
    /** What the source can do; the demo's everything unless a case says otherwise. */
    can?: Can;
  } = {}
) {
  const input: HostInput = opts.input ?? hostFixture(name);
  const steps = opts.steps ?? productionSteps(input);
  const now = opts.now ?? input.sources.slurm.asOf + 23_000;
  const headingRef = createRef<HTMLHeadingElement>();
  const handlers = {
    onOpen: vi.fn(),
    onProbe: vi.fn(),
    onRun: vi.fn(),
    onStop: vi.fn(),
  };
  const who = operator(opts.can ?? CAN_ALL);
  const card = (list: ProductionStep[], running: CardRun, shown = true) => (
    <InUtc now={now} who={who}>
      <h1>{input.detail.host.name}</h1>
      {shown && (
        <TodoCard
          isNarrow={false}
          input={input}
          steps={list}
          view={opts.ended ?? viewOf(running)}
          intent="warning"
          headingRef={headingRef}
          {...handlers}
        />
      )}
    </InUtc>
  );
  const { rerender } = render(card(steps, opts.running ?? null));
  return {
    headingRef,
    input,
    steps,
    now,
    ...handlers,
    again: (list: ProductionStep[], running: CardRun = opts.running ?? null) =>
      rerender(card(list, running)),
    /** The card goes, as when the host is back in production. */
    gone: () => rerender(card(steps, null, false)),
  };
}

// A row of the steps left, by its number among all the steps: a step done has no row. The number
// is read in the title, for a screen reader, as the mark of a step in flight holds a spinner.
const rows = () => within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('listitem');
const numberOf = (li: HTMLElement) =>
  /^Step (\d+),/.exec(li.querySelector('.sr-only')?.textContent ?? '')?.[1];
const row = (n: number) => {
  const found = rows().find((li) => numberOf(li) === String(n));
  if (found === undefined) throw new Error(`no row numbered ${n}`);
  return found;
};
const hasRow = (n: number) => rows().some((li) => numberOf(li) === String(n));
// The folded line of the steps done.
const doneLine = () => screen.getByText(/^Done:/).parentElement!;
const isPrimary = (b: HTMLElement) => b.className.includes('shadow-sm');

/** The classes Cosmos draws a step's small primary `Button` with in `intent`: its whole look. */
function primaryLook(intent: ButtonProps['intent']) {
  const { container, unmount } = render(
    <Button variant="primary" intent={intent} size="sm" icon={CirclePause}>
      Look
    </Button>
  );
  const look = (container.firstElementChild as HTMLElement).className;
  unmount();
  return look;
}

/**
 * The tint Cosmos gives an `AlertBanner` of `intent`, by no colour's name: the classes of its
 * `surface` (the banner) or of its `text` (the body) that a `warning` banner lacks. No run's tone is
 * `warning`, so what is left is the intent's own.
 */
function bannerTint(intent: 'info' | 'success' | 'danger', part: 'surface' | 'text') {
  const classesOf = (of: typeof intent | 'warning') => {
    const { container, unmount } = render(<AlertBanner intent={of}>Body</AlertBanner>);
    const banner = within(container);
    const element = part === 'surface' ? banner.getByRole('alert') : banner.getByText('Body');
    const classes = [...element.classList];
    unmount();
    return classes;
  };
  const warning = new Set(classesOf('warning'));
  const tint = classesOf(intent).filter((name) => !warning.has(name));
  if (tint.length === 0) throw new Error(`Cosmos draws ${intent} and warning alike`);
  return tint.join(' ');
}

describe('TodoCard', () => {
  it('draws no button for who cannot act: the states, the reasons and the count stay', () => {
    show('c017', { can: CAN_NOTHING });
    const card = screen.getByRole('region', { name: 'Back to production' });
    expect(within(card).queryAllByRole('button')).toEqual([]);
    expect(card).not.toHaveTextContent('optional');
    expect(screen.getByText('2 of 6 done')).toBeInTheDocument();
    expect(rows().map(numberOf)).toEqual(['2', '3', '4', '6']);
    expect(row(4)).toHaveTextContent('Probes still fail: acknowledge once they pass.');
    expect(row(6)).toHaveTextContent('Once Supervision is clear.');
    for (const li of rows()) expect(li.children).toHaveLength(2);
    expect(doneLine()).toHaveTextContent('Not in maintenance');
  });

  it('says that the store has not answered for the record, and still takes one', () => {
    const { onOpen } = show('c017', { input: storeUnread(hostFixture('c017')) });
    expect(row(2)).toHaveTextContent(/^2Step 2, unknown: /);
    expect(row(2)).toHaveTextContent("No answer yet from BBUI's store.");
    const card = screen.getByRole('region', { name: 'Back to production' });
    expect(card).not.toHaveTextContent('Write down what was done first');
    expect(card).toHaveTextContent("BBUI's store has no fresh data: the steps cannot be checked.");
    expect(screen.getByRole('button', { name: 'Run the remaining steps…' })).toBeDisabled();
    // Writing does not wait for what was written.
    fireEvent.click(within(row(2)).getByRole('button', { name: /note/i }));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith('note', expect.anything());
    expect(within(row(2)).getByRole('button', { name: 'Logbook entry…' })).toBeEnabled();
  });

  it('draws no lock for a step that is blocked with no reason', () => {
    const steps: ProductionStep[] = [
      { id: 'probe', state: 'todo' },
      { id: 'ack', state: 'blocked' },
    ];
    show('c017', { steps, can: CAN_NOTHING });
    expect(row(2)).toHaveTextContent(/^2Step 2, blocked: Acknowledge the error$/);
    expect(row(2).querySelector('svg')).toBeNull();
  });

  it('draws no reason of a Run that is not there', () => {
    show('stale-slurm', { can: CAN_NOTHING });
    const card = screen.getByRole('region', { name: 'Back to production' });
    expect(card).not.toHaveTextContent(/steps cannot be checked|Write down what was done first/);
    expect(card).toHaveTextContent('No fresh data from Slurm');
  });

  it('offers no maintenance where the list has no step to end one', () => {
    const steps: ProductionStep[] = [
      { id: 'drain', state: 'done' },
      { id: 'resume', state: 'todo' },
    ];
    show('c098', { steps });
    expect(screen.queryByRole('button', { name: 'Start maintenance…' })).toBeNull();
  });

  it('heads with "Back to production", "2 of 6 done", a segmented progress, and "Run the remaining steps"', () => {
    const { headingRef } = show('c017');
    const heading = screen.getByRole('heading', { name: 'Back to production', level: 2 });
    expect(heading).toHaveAttribute('tabindex', '-1');
    expect(heading).toBe(headingRef.current);
    // The section has the id the page's hash points at.
    expect(heading.closest('section')).toHaveAttribute('id', 'back-to-production');
    expect(screen.getByText('2 of 6 done')).toBeInTheDocument();
    const bar = screen.getByRole('progressbar', { name: 'Steps done' });
    expect(bar).toHaveAttribute('aria-valuenow', '2');
    expect(bar).toHaveAttribute('aria-valuemax', '6');
    expect(bar).toHaveAttribute('aria-valuetext', '2 of 6');
    expect(screen.getByRole('button', { name: 'Run the remaining steps…' })).toBeInTheDocument();
  });
  it('c017: folds the two steps done in one line, and numbers the rows left 2, 3, 4 and 6', () => {
    const { onOpen } = show('c017');
    expect(screen.getByText('2 of 6 done')).toBeInTheDocument();
    expect(doneLine()).toHaveTextContent(
      /^Done: Drained .* ago by supervision: .* · Not in maintenance$/
    );
    // It ends with the optional maintenance: the word, then a quiet button.
    const line = doneLine().parentElement!;
    expect(line).toHaveTextContent(/optional\s*Start maintenance…$/);
    const start = within(line).getByRole('button', { name: 'Start maintenance…' });
    expect(start.className).not.toMatch(/shadow-sm|border /);
    fireEvent.click(start);
    expect(onOpen).toHaveBeenCalledWith('maintStart', expect.anything());
    expect(rows().map((li) => li.querySelector('[aria-hidden="true"]')?.textContent)).toEqual([
      '2',
      '3',
      '4',
      '6',
    ]);
    // The facts are said once: the steps done have no row.
    expect(screen.queryByRole('list', { name: 'How it was taken out' })).toBeNull();
    expect(screen.getAllByText(/Drained/)).toHaveLength(1);
  });
  it('c211 and c145: the folded line says Drained, or Down since, with the maintenance not offered', () => {
    show('c211');
    expect(doneLine()).toHaveTextContent(/^Done: Drained .* ago by jdoe: DIMM B2 swap/);
    // c211 is in maintenance: its End maintenance is a step to do, and Start is not offered.
    expect(screen.queryByRole('button', { name: 'Start maintenance…' })).toBeNull();
    expect(screen.queryByText('optional')).toBeNull();
    cleanup();
    show('c145');
    expect(doneLine()).toHaveTextContent(/^Done: Down since .* UTC: Not responding/);
  });
  it('a node just resumed: Drain reads as done, and Resume waits for its slurmd', () => {
    const { detail, ...rest } = hostFixture('c211');
    const host = {
      ...detail.host,
      slurm: 'resuming' as const,
      slurmReason: '',
      slurmReasonAt: null,
    };
    show('c211', { input: { ...rest, detail: { ...detail, host } } });
    expect(doneLine()).toHaveTextContent(/^Done: Resuming in Slurm/);
    expect(rows().at(-1)).toHaveTextContent('Waiting for its slurmd to answer.');
    expect(screen.getByRole('button', { name: /^Resume/ })).toBeDisabled();
  });
  it('c330: Drain is row 1, to do with its words, and the badge reads "1 of 6 done"', () => {
    // Without this, the check below could pass on two intents Cosmos draws alike.
    expect(primaryLook('danger')).not.toBe(primaryLook('brand'));
    const { onOpen } = show('c330');
    expect(screen.getByText('1 of 6 done')).toBeInTheDocument();
    expect(row(1)).toHaveTextContent('Drain it in Slurm');
    expect(row(1)).toHaveTextContent('Still takes jobs: drain it before you touch the BMC');
    const drain = within(row(1)).getByRole('button', { name: 'Drain…' });
    // The next step is the primary button; Drain left to do has the danger look.
    expect(isPrimary(drain)).toBe(true);
    expect(drain).toHaveClass(primaryLook('danger'), { exact: true });
    expect(row(1).querySelector('[aria-hidden="true"]')).toHaveAttribute('data-status', 'failed');
    fireEvent.click(drain);
    expect(onOpen).toHaveBeenCalledWith('drain', expect.anything());
    // The other buttons are secondary.
    for (const button of screen.getAllByRole('button', { name: /^(Add note…|Probe now)$/ })) {
      expect(isPrimary(button)).toBe(false);
    }
  });

  it('offers no optional maintenance while Supervision has no fresh data', () => {
    const steps: ProductionStep[] = [
      {
        id: 'record',
        state: 'done',
        record: { kind: 'note', text: 'x', by: 'jdoe', at: 1, removed: null },
      },
      { id: 'probe', state: 'unknown', stale: { pack: 'supervision', since: null } },
    ];
    show('never-supervision', { steps });
    expect(screen.queryByRole('button', { name: 'Start maintenance…' })).toBeNull();
    expect(screen.queryByText('optional')).toBeNull();
  });
  it("shows each step's state, reason and button", () => {
    const input = hostFixture('c017-mockup');
    const failing = input.detail.supervision.probes.filter((p) => p.ok === false);
    const steps: ProductionStep[] = [
      {
        id: 'record',
        state: 'todo',
        hint: 'No start time is known: a note or logbook entry from the last 7 days counts.',
      },
      { id: 'probe', state: 'failed', failing },
      { id: 'ack', state: 'blocked', blockedBy: 'Probes still fail: acknowledge once they pass.' },
      { id: 'endMaint', state: 'unknown', stale: { pack: 'supervision', since: 'neverProbed' } },
      { id: 'resume', state: 'blocked', blockedBy: 'Once Supervision is clear.' },
    ];
    const { onOpen, onProbe } = show('c017-mockup', { steps });
    // The state is in the title, for a screen reader: the mark only draws it.
    expect(row(1)).toHaveTextContent(/^1Step 1, next: Repair it, then write down what was done/);
    expect(row(1)).toHaveTextContent(
      'No start time is known: a note or logbook entry from the last 7 days counts.'
    );
    fireEvent.click(within(row(1)).getByRole('button', { name: 'Add note…' }));
    expect(onOpen).toHaveBeenCalledWith('note', expect.anything());

    expect(row(2)).toHaveTextContent('Step 2, failed: ');
    expect(row(2)).toHaveTextContent(
      `${failing[0]!.label} (${checkShort(failing[0]!.id)}) still fail`
    );
    expect(row(2)).toHaveTextContent(/ago/);
    fireEvent.click(within(row(2)).getByRole('button', { name: 'Probe now' }));
    expect(onProbe).toHaveBeenCalledOnce();

    expect(row(3)).toHaveTextContent('Probes still fail: acknowledge once they pass.');
    expect(within(row(3)).getByRole('button', { name: 'Acknowledge error…' })).toBeDisabled();
    expect(row(4)).toHaveTextContent('Never probed');
    expect(within(row(4)).getByRole('button', { name: 'End maintenance…' })).toBeDisabled();
    expect(row(5)).toHaveTextContent('Once Supervision is clear.');
    expect(within(row(5)).getByRole('button', { name: 'Resume…' })).toBeDisabled();
  });

  it('Resume… opens its dialog, as Acknowledge error… does', () => {
    const record: ProductionStep = {
      id: 'record',
      state: 'done',
      record: { kind: 'note', text: 'x', by: 'jdoe', at: 1, removed: null },
    };
    const steps: ProductionStep[] = [
      record,
      { id: 'probe', state: 'done' },
      { id: 'ack', state: 'done' },
      { id: 'endMaint', state: 'done' },
      { id: 'resume', state: 'todo' },
    ];
    const { onOpen, onProbe } = show('c017', { steps });
    const resume = within(row(5)).getByRole('button', { name: 'Resume…' });
    fireEvent.click(resume);
    expect(onOpen).toHaveBeenCalledExactlyOnceWith('resume', expect.anything());
    // The dialog gives the focus back to the button while it is there.
    expect(onOpen.mock.calls[0]![1].current).toBe(resume);
    expect(onProbe).not.toHaveBeenCalled();
  });

  it('the folded line names the probes that the last pass could not check', () => {
    const input = hostFixture('c211');
    const [first, second] = input.detail.supervision.probes;
    const stepsWith = (probes: ProbeResult[]) =>
      productionSteps(input).map((s) =>
        s.id === 'probe'
          ? { ...s, state: 'done' as const, notChecked: { probes, at: input.now } }
          : s
      );
    const { again } = show('c211', { input, steps: stepsWith([first!]) });
    expect(doneLine()).toHaveTextContent(/Last pass .* ago: SSH reachable was not checked/);
    expect(doneLine()).not.toHaveTextContent('every check passed');
    again(stepsWith([first!, second!]));
    expect(doneLine()).toHaveTextContent(`: ${first!.label} and ${second!.label} were not checked`);
  });

  it.each([
    ['a last pass', 0, 0],
    ['a last pass at another time', -60_000, 0],
    ['no last pass', null, 0],
    ['no last pass, and a step without its time', null, NaN],
  ])('the folded line says that a probe was not checked, with %s', (_, pass, at) => {
    const base = hostFixture('c211');
    const { supervision } = base.detail;
    const lastProbe = pass === null ? null : base.now + pass;
    const input = {
      ...base,
      detail: { ...base.detail, supervision: { ...supervision, lastProbe } },
    };
    const id = 'check_prometheus@node_temperature';
    const probes = [{ ...supervision.probes[0]!, id, ok: null, notChecked: true }];
    const steps = productionSteps(base).map((s) =>
      s.id === 'probe'
        ? { id: s.id, state: 'done' as const, notChecked: { probes, at: base.now + at } }
        : s
    );
    show('c211', { input, steps });
    expect(doneLine()).toHaveTextContent('Node temperature was not checked');
    expect(doneLine()).not.toHaveTextContent(/every (probe passes|check passed)/i);
  });

  it('a probe step to do always says which probes were not checked', () => {
    const input = hostFixture('c017');
    const probes = input.detail.supervision.probes.slice(0, 2);
    const hint = 'SSH reachable stopped this host, and the last pass did not check it.';
    const stepsWith = (over: Partial<ProductionStep>) =>
      productionSteps(input).map((s) =>
        s.id === 'probe'
          ? { id: s.id, state: 'todo' as const, notChecked: { probes, at: input.now }, ...over }
          : s
      );
    const { again } = show('c017', { input, steps: stepsWith({}) });
    expect(row(3)).toHaveTextContent(`SSH reachable and ${probes[1]!.label} were not checked`);
    expect(within(row(3)).getByRole('button', { name: 'Probe now' })).toBeEnabled();
    again(stepsWith({ hint }));
    expect(row(3)).toHaveTextContent(hint);
    expect(row(3)).not.toHaveTextContent('were not checked');
  });

  it('says what made a step done in the folded line, and draws no row or button for it', () => {
    const base = hostFixture('c017');
    const input: HostInput = {
      ...base,
      detail: { ...base.detail, host: { ...base.detail.host, slurm: 'idle' } },
    };
    const steps: ProductionStep[] = [
      { id: 'record', state: 'todo' },
      { id: 'probe', state: 'done' },
      { id: 'ack', state: 'done' },
      { id: 'endMaint', state: 'done' },
      { id: 'resume', state: 'done' },
    ];
    show('c017', { steps, input });
    // What made it so: the last pass, and when. The title already says what the step wants.
    expect(doneLine()).toHaveTextContent(
      /Last pass .* ago: every check passed · No latched error · Not in maintenance · Idle in Slurm/
    );
    for (const n of [2, 3, 4, 5]) expect(hasRow(n)).toBe(false);
    expect(screen.getByText('4 of 5 done')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Steps done' })).toHaveAttribute(
      'aria-valuenow',
      '4'
    );
  });
  it('step 1 done says "Written … ago by jdoe: DIMM B2 replaced" in the folded line', () => {
    const now = Date.UTC(2026, 11, 15, 10, 0, 0);
    const steps: ProductionStep[] = [
      {
        id: 'record',
        state: 'done',
        record: {
          kind: 'note',
          text: 'DIMM B2 replaced',
          by: 'jdoe',
          at: now - 20 * MIN,
          removed: null,
        },
      },
      { id: 'probe', state: 'todo' },
    ];
    show('c017', { steps, now });
    expect(doneLine()).toHaveTextContent('Written 20 minutes ago by jdoe: DIMM B2 replaced');
    expect(hasRow(1)).toBe(false);
  });
  it('step 1 is still done once its text was removed, and says by whom', () => {
    const now = Date.UTC(2026, 11, 15, 10, 0, 0);
    const removed = { by: 'jdoe', at: now - MIN, reason: 'it held a password' };
    const steps: ProductionStep[] = [
      {
        id: 'record',
        state: 'done',
        record: { kind: 'note', text: '', by: 'mlefevre', at: now - 25 * MIN, removed },
      },
      { id: 'probe', state: 'todo' },
    ];
    show('c017', { steps, now });
    expect(doneLine()).toHaveTextContent(
      'Written 25 minutes ago by mlefevre, text removed by jdoe'
    );
    expect(doneLine()).not.toHaveTextContent('mlefevre:');
  });
  it('the blocked reason comes before Run in the DOM, and Run is described by it', () => {
    show('c017');
    const run = screen.getByRole('button', { name: 'Run the remaining steps…' });
    const reason = screen.getByText('Write down what was done first (step 2).');
    expect(reason.tagName).toBe('P');
    expect(reason.compareDocumentPosition(run) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(run).toHaveAttribute('aria-describedby', reason.id);
  });

  it('Run is disabled with "Write down what was done first (step 2)."', () => {
    show('c017');
    const run = screen.getByRole('button', { name: 'Run the remaining steps…' });
    expect(run).toBeDisabled();
    expect(run).toHaveAccessibleDescription('Write down what was done first (step 2).');
  });

  it('Run keeps its reason and its description once a run has ended, and only a run going hides them', () => {
    const ended: RunView = {
      kind: 'takeOut',
      going: false,
      done: true,
      step: null,
      message: 'c017 is out of production',
    };
    show('c017', { ended });
    const run = screen.getByRole('button', { name: 'Run the remaining steps…' });
    expect(run).toBeDisabled();
    expect(run).toHaveAccessibleDescription('Write down what was done first (step 2).');
    expect(screen.getByRole('status')).toHaveTextContent('c017 is out of production');
    // The reason is stated once, in the card.
    expect(screen.getAllByText('Write down what was done first (step 2).')).toHaveLength(1);
  });

  it('Run says the other reasons of runBlockedReason, and runs when there is none', () => {
    const record: ProductionStep = {
      id: 'record',
      state: 'done',
      record: { kind: 'note', text: 'x', by: 'jdoe', at: 1, removed: null },
    };
    const unknown: ProductionStep[] = [
      record,
      { id: 'probe', state: 'todo' },
      { id: 'resume', state: 'unknown', stale: { pack: 'slurm', since: null } },
    ];
    const first = show('c017', { steps: unknown });
    expect(screen.getByRole('button', { name: 'Run the remaining steps…' })).toBeDisabled();
    expect(
      screen.getByText('Slurm has no fresh data: the steps cannot be checked.')
    ).toBeInTheDocument();
    expect(first.onRun).not.toHaveBeenCalled();
  });

  it('is disabled while Take out of production runs', () => {
    const record: ProductionStep = {
      id: 'record',
      state: 'done',
      record: { kind: 'note', text: 'x', by: 'jdoe', at: 1, removed: null },
    };
    const steps: ProductionStep[] = [record, { id: 'probe', state: 'todo' }];
    show('c017', { steps, running: { kind: 'takeOut', step: 'drain' } });
    expect(screen.getByRole('button', { name: 'Run the remaining steps…' })).toBeDisabled();
    // The run's line takes the place of the reason, and holds Stop.
    expect(screen.queryByText('Taking out of production is still running.')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('takeOut runs');
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();
  });

  it("holds the run's one live region, empty before a run, in the tone of how it goes", () => {
    const steps: ProductionStep[] = [
      {
        id: 'record',
        state: 'done',
        record: { kind: 'note', text: 'x', by: 'jdoe', at: 1, removed: null },
      },
      { id: 'probe', state: 'todo' },
    ];
    // Without this, the check below could pass on two intents Cosmos draws alike.
    expect(bannerTint('info', 'text')).not.toBe(bannerTint('danger', 'text'));
    const first = show('c017', { steps });
    const status = screen.getByRole('status');
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(status).toBeEmptyDOMElement();
    first.again(steps, { kind: 'back', step: 'probe' });
    // The same region now holds the message.
    expect(screen.getByRole('status')).toBe(status);
    expect(status).toHaveTextContent('back runs');
    // The run goes: the line has the text of an info banner.
    expect(status.parentElement).toHaveClass(bannerTint('info', 'text'));
  });

  it("keeps Run, with the run's last status in place of its reason, once the run has ended", () => {
    const steps: ProductionStep[] = [
      {
        id: 'record',
        state: 'done',
        record: { kind: 'note', text: 'x', by: 'jdoe', at: 1, removed: null },
      },
      { id: 'probe', state: 'todo' },
    ];
    const stopped: RunView = {
      kind: 'back',
      going: false,
      done: false,
      step: null,
      message: 'Stopped by you after Probe now.',
    };
    expect(bannerTint('danger', 'text')).not.toBe(bannerTint('success', 'text'));
    const input = hostFixture('c017');
    render(
      <InUtc now={input.sources.slurm.asOf}>
        <TodoCard
          isNarrow={false}
          input={input}
          steps={steps}
          view={stopped}
          intent="warning"
          onOpen={() => {}}
          onProbe={() => {}}
          onRun={() => {}}
          onStop={() => {}}
        />
      </InUtc>
    );
    expect(screen.getByRole('button', { name: 'Run the remaining steps…' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent(/^Stopped by you after Probe now\.$/);
    // Stopped: the text of a danger banner.
    expect(screen.getByRole('status').parentElement).toHaveClass(bannerTint('danger', 'text'));
  });

  it.each([
    [false, 'beside the title'],
    [true, 'under the steps'],
  ])('with isNarrow %s, has Run %s, and every step its button', (isNarrow) => {
    const input = hostFixture('c017');
    const steps = productionSteps(input);
    render(
      <InUtc now={input.sources.slurm.asOf}>
        <TodoCard
          isNarrow={isNarrow}
          input={input}
          steps={steps}
          view={null}
          intent="warning"
          onOpen={() => {}}
          onProbe={() => {}}
          onRun={() => {}}
          onStop={() => {}}
        />
      </InUtc>
    );
    const run = screen.getByRole('button', { name: 'Run the remaining steps…' });
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('[data-step-button]')];
    const isAfter = (button: HTMLElement) =>
      (button.compareDocumentPosition(run) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    expect(new Set(buttons.map(isAfter))).toEqual(new Set([isNarrow]));
    // A blocked step keeps its button, disabled.
    const blocked = steps.filter((s) => s.state === 'blocked').map((s) => s.id);
    expect(blocked).not.toEqual([]);
    for (const id of blocked) {
      expect(buttons.find((b) => b.dataset.stepButton === id)).toBeDisabled();
    }
  });

  it('runs the remaining steps when it is enabled', () => {
    const steps: ProductionStep[] = [
      {
        id: 'record',
        state: 'done',
        record: { kind: 'note', text: 'x', by: 'jdoe', at: 1, removed: null },
      },
      { id: 'probe', state: 'todo' },
    ];
    const { onRun } = show('c017', { steps });
    fireEvent.click(screen.getByRole('button', { name: 'Run the remaining steps…' }));
    expect(onRun).toHaveBeenCalledOnce();
  });

  it('Drain: its words while to do and while it runs, its fact once done', () => {
    const taking = hostFixture('c017');
    const input: WholeInput = {
      ...taking,
      detail: {
        ...taking.detail,
        host: { ...taking.detail.host, slurm: 'idle', slurmReason: '', slurmReasonAt: null },
        // c017's BMC check fails: the case without it is the plain one.
        supervision: {
          ...taking.detail.supervision,
          probes: taking.detail.supervision.probes.filter((p) => p.id !== 'check_bmc'),
        },
      },
    };
    const { onOpen } = show('c017', { input });
    expect(row(1)).toHaveTextContent('Drain it in Slurm');
    expect(row(1)).toHaveTextContent('Still takes jobs: drain it before the repair');
    fireEvent.click(within(row(1)).getByRole('button', { name: 'Drain…' }));
    expect(onOpen).toHaveBeenCalledWith('drain', expect.anything());
    cleanup();

    // A failing BMC check: the BMC is what the repair touches.
    const bmc: HostInput = {
      ...input,
      detail: {
        ...input.detail,
        supervision: {
          ...input.detail.supervision,
          probes: [
            { id: 'check_bmc', label: 'BMC', args: '', ok: false, notChecked: false, output: '' },
          ],
        },
      },
    };
    show('c017', { input: bmc });
    expect(row(1)).toHaveTextContent('Still takes jobs: drain it before you touch the BMC');
    cleanup();

    show('c017', { input: bmc, running: { kind: 'back', step: 'drain' } });
    expect(row(1)).toHaveTextContent('Draining…');
    cleanup();

    show('c211');
    expect(hasRow(1)).toBe(false);
    expect(doneLine()).toHaveTextContent(/^Done: Drained .* ago by jdoe: DIMM B2 swap/);
    cleanup();
    show('c145');
    expect(doneLine()).toHaveTextContent(/^Done: Down since .*: Not responding/);
  });

  it('while a run goes, Run turns into Stop and the step in flight shows its spinner', () => {
    const steps: ProductionStep[] = [
      {
        id: 'record',
        state: 'done',
        record: { kind: 'note', text: 'x', by: 'jdoe', at: 1, removed: null },
      },
      { id: 'probe', state: 'todo' },
      { id: 'ack', state: 'blocked', blockedBy: 'Probes still fail: acknowledge once they pass.' },
    ];
    const { onStop } = show('c017', { steps, running: { kind: 'back', step: 'probe' } });
    expect(screen.queryByRole('button', { name: 'Run the remaining steps…' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(onStop).toHaveBeenCalledOnce();
    // The card holds the run's one live region.
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(row(2)).toHaveTextContent('Probing…');
  });

  it('disables the button of the step in flight, described by what it does', () => {
    const steps: ProductionStep[] = [
      {
        id: 'record',
        state: 'done',
        record: { kind: 'note', text: 'x', by: 'jdoe', at: 1, removed: null },
      },
      { id: 'probe', state: 'todo' },
      { id: 'ack', state: 'todo' },
    ];
    const { onProbe } = show('c017', { steps, running: { kind: 'back', step: 'probe' } });
    const probe = within(row(2)).getByRole('button', { name: 'Probe now' });
    expect(probe).toBeDisabled();
    expect(probe).toHaveAccessibleDescription('Probing…');
    fireEvent.click(probe);
    expect(onProbe).not.toHaveBeenCalled();
    // The steps after it keep their buttons.
    expect(within(row(3)).getByRole('button', { name: 'Acknowledge error…' })).toBeEnabled();
  });

  it('puts the folded line above the steps left', () => {
    show('c017');
    const steps = screen.getByRole('list', { name: 'Steps' });
    expect(
      doneLine().compareDocumentPosition(steps) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });
  it('says why Run is disabled when Supervision has no fresh data', () => {
    const steps: ProductionStep[] = [
      {
        id: 'record',
        state: 'done',
        record: { kind: 'note', text: 'x', by: 'jdoe', at: 1, removed: null },
      },
      { id: 'probe', state: 'unknown', stale: { pack: 'supervision', since: null } },
    ];
    show('c017', { steps });
    expect(
      screen.getByRole('button', { name: 'Run the remaining steps…' })
    ).toHaveAccessibleDescription('Supervision has no fresh data: the steps cannot be checked.');
  });

  it('says Blocked and Unknown in the state words, and links a disabled button to its reason', () => {
    const steps: ProductionStep[] = [
      { id: 'record', state: 'todo' },
      { id: 'probe', state: 'unknown', stale: { pack: 'supervision', since: 'neverProbed' } },
      { id: 'ack', state: 'blocked', blockedBy: 'Probes still fail: acknowledge once they pass.' },
    ];
    show('c017', { steps });
    expect(row(2)).toHaveTextContent('Step 2, unknown: ');
    expect(row(3)).toHaveTextContent('Step 3, blocked: ');
    expect(within(row(3)).getByRole('button')).toHaveAccessibleDescription(
      'Probes still fail: acknowledge once they pass.'
    );
    expect(within(row(2)).getByRole('button')).toHaveAccessibleDescription('Never probed');
  });

  it('puts a lock, hidden from a screen reader, before the reason of a blocked step only', () => {
    const steps: ProductionStep[] = [
      { id: 'record', state: 'todo' },
      { id: 'probe', state: 'unknown', stale: { pack: 'supervision', since: null } },
      { id: 'ack', state: 'blocked', blockedBy: 'Probes still fail: acknowledge once they pass.' },
    ];
    show('c017', { steps });
    const lock = row(3).querySelector('svg.lucide-lock');
    expect(lock).not.toBeNull();
    expect(lock).toHaveAttribute('aria-hidden', 'true');
    // The lock sits in the reason's line, before its text.
    expect(lock!.parentElement).toHaveTextContent('Probes still fail: acknowledge once they pass.');
    expect(row(2).querySelector('svg.lucide-lock')).toBeNull();
  });

  it('on an out node with stale Slurm, the first step to do is next, not the Drain nobody can act on', () => {
    const c017 = hostFixture('c017');
    const input: HostInput = {
      ...c017,
      sources: { ...c017.sources, slurm: { ...c017.sources.slurm, asOf: 0 } },
    };
    const steps = productionSteps(input);
    expect(steps[0]).toMatchObject({ id: 'drain', state: 'unknown' });
    show('c017', { input, steps, now: Date.now() });
    expect(within(row(1)).getByRole('button', { name: 'Drain…' })).toBeDisabled();
    expect(row(1)).not.toHaveTextContent('Step 1, next');
    expect(row(2)).toHaveTextContent('Step 2, next: ');
    // One filled button a step, the last.
    expect(isPrimary(within(row(2)).getByRole('button', { name: 'Add note…' }))).toBe(false);
    expect(isPrimary(within(row(2)).getByRole('button', { name: 'Logbook entry…' }))).toBe(true);
  });

  it('keeps danger on a failed step, even when it is the next one', () => {
    const failing = hostFixture('c017').detail.supervision.probes.filter((p) => p.ok === false);
    show('c017', {
      steps: [
        {
          id: 'record',
          state: 'done',
          record: { kind: 'note', text: 'x', by: 'jdoe', at: 1, removed: null },
        },
        { id: 'probe', state: 'failed', failing },
      ],
    });
    // Red, not the accent of the next step: its mark and the line that says what still fails.
    expect(row(2).querySelector('[aria-hidden="true"]')).toHaveAttribute('data-status', 'failed');
    expect(
      within(row(2))
        .getByText(/still fail/)
        .closest('div')
    ).toHaveClass('text-red-700');
  });

  it('gives the focus back to the next step once its dialog step is done, else to Run', () => {
    const record: ProductionStep = {
      id: 'record',
      state: 'done',
      record: { kind: 'note', text: 'x', by: 'jdoe', at: 1, removed: null },
    };
    const before: ProductionStep[] = [
      record,
      { id: 'probe', state: 'done' },
      { id: 'ack', state: 'todo' },
      {
        id: 'endMaint',
        state: 'blocked',
        blockedBy:
          'Once the probes pass and the error is acknowledged: the loop takes the host back at once.',
      },
    ];
    const { onOpen, again } = show('c017', { steps: before });
    fireEvent.click(within(row(3)).getByRole('button', { name: 'Acknowledge error…' }));
    const [, returnFocus] = onOpen.mock.calls[0]!;
    expect(returnFocus.current).toBe(within(row(3)).getByRole('button'));
    again([
      record,
      { id: 'probe', state: 'done' },
      { id: 'ack', state: 'done' },
      { id: 'endMaint', state: 'todo' },
    ]);
    expect(returnFocus.current).toBe(
      within(row(4)).getByRole('button', { name: 'End maintenance…' })
    );
    again([
      record,
      { id: 'probe', state: 'done' },
      { id: 'ack', state: 'done' },
      { id: 'endMaint', state: 'done' },
    ]);
    expect(returnFocus.current).toBe(
      screen.getByRole('button', { name: 'Run the remaining steps…' })
    );
  });

  it('the record step offers Logbook entry… beside Add note…', () => {
    const { onOpen, again, steps } = show('c017');
    // The line under the step: what counts as the record.
    expect(row(2)).toHaveTextContent(
      'Repair it, then write down what was doneA note, or a logbook entry (part, serial, ticket)'
    );
    expect(
      within(row(2))
        .getAllByRole('button')
        .map((b) => b.textContent)
    ).toEqual(['Add note…', 'Logbook entry…']);
    const entry = within(row(2)).getByRole('button', { name: 'Logbook entry…' });
    fireEvent.click(entry);
    expect(onOpen).toHaveBeenCalledWith('logbook', expect.anything());
    // Its dialog gives the focus back to it, not to Add note…; once the entry ticks the record and
    // both buttons go, to the next step's button.
    const [, returnFocus] = onOpen.mock.calls[0]!;
    expect(returnFocus.current).toBe(entry);
    fireEvent.click(within(row(2)).getByRole('button', { name: 'Add note…' }));
    expect(onOpen).toHaveBeenLastCalledWith('note', expect.anything());
    expect(onOpen.mock.calls[1]![1].current).toBe(
      within(row(2)).getByRole('button', { name: 'Add note…' })
    );
    const record: ProductionStep = {
      id: 'record',
      state: 'done',
      record: { kind: 'logbook', text: 'Fan replaced', by: 'jdoe', at: 1, removed: null },
    };
    again(steps.map((step) => (step.id === 'record' ? record : step)));
    expect(hasRow(2)).toBe(false);
    expect(doneLine()).toHaveTextContent(/Written .* by jdoe: Fan replaced/);
    expect(returnFocus.current).toBe(within(row(3)).getByRole('button', { name: 'Probe now' }));
  });

  it('moves the focus on when a direct step is done and its button goes', () => {
    const record: ProductionStep = {
      id: 'record',
      state: 'done',
      record: { kind: 'note', text: 'x', by: 'jdoe', at: 1, removed: null },
    };
    const { again } = show('c017', {
      steps: [
        record,
        { id: 'probe', state: 'todo' },
        { id: 'ack', state: 'blocked', blockedBy: 'b' },
      ],
    });
    const probe = within(row(2)).getByRole('button', { name: 'Probe now' });
    probe.focus();
    fireEvent.click(probe);
    again([record, { id: 'probe', state: 'done' }, { id: 'ack', state: 'todo' }]);
    expect(document.activeElement).toBe(
      within(row(3)).getByRole('button', { name: 'Acknowledge error…' })
    );
  });

  it("moves no focus a step's button did not hold as it went", () => {
    const record: ProductionStep = {
      id: 'record',
      state: 'done',
      record: { kind: 'note', text: 'x', by: 'jdoe', at: 1, removed: null },
    };
    const todo: ProductionStep[] = [
      record,
      { id: 'probe', state: 'todo' },
      { id: 'ack', state: 'blocked', blockedBy: 'b' },
    ];
    const { again } = show('c017', { steps: todo });
    const probe = within(row(2)).getByRole('button', { name: 'Probe now' });
    probe.focus();
    fireEvent.click(probe);
    // The action fails: the step and its button stay.
    again([...todo]);
    // The focus moves on to a control outside the card, which then goes, and the page has none.
    const outside = document.createElement('button');
    document.body.append(outside);
    outside.focus();
    again([...todo]);
    outside.remove();
    // Someone else did the step: Probe now goes without the focus. It takes none.
    again([record, { id: 'probe', state: 'done' }, { id: 'ack', state: 'todo' }]);
    expect(document.activeElement).toBe(document.body);
  });

  it("when a run ends with its Stop focused, the focus goes to Run, else the card's heading, else the page's", () => {
    const record: ProductionStep = {
      id: 'record',
      state: 'done',
      record: { kind: 'note', text: 'x', by: 'jdoe', at: 1, removed: null },
    };
    const going: CardRun = { kind: 'back', step: 'probe' };
    const stop = () => screen.getByRole('button', { name: 'Stop' });

    // Stopped with a step left: Run.
    const todo: ProductionStep[] = [record, { id: 'probe', state: 'todo' }];
    const first = show('c017', { steps: todo, running: going });
    act(() => stop().focus());
    first.again(todo, null);
    expect(screen.getByRole('button', { name: 'Run the remaining steps…' })).toHaveFocus();
    first.again(todo, going);
    act(() => stop().focus());
    // Supervision went silent during the run: Run is disabled, the heading takes the focus.
    const unknown: ProductionStep[] = [
      record,
      { id: 'probe', state: 'unknown', stale: { pack: 'supervision', since: null } },
    ];
    first.again(unknown, null);
    expect(screen.getByRole('button', { name: 'Run the remaining steps…' })).toBeDisabled();
    expect(screen.getByRole('heading', { name: 'Back to production' })).toHaveFocus();
    first.again(todo, going);
    act(() => stop().focus());
    // Done: the card goes with the host back in production, and the page's heading takes it.
    first.gone();
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  it("gives the page's heading the focus when the card goes with it, and takes none it did not have", () => {
    const steps: ProductionStep[] = [
      {
        id: 'record',
        state: 'done',
        record: { kind: 'note', text: 'x', by: 'jdoe', at: 1, removed: null },
      },
      { id: 'probe', state: 'done' },
      { id: 'ack', state: 'done' },
      { id: 'endMaint', state: 'done' },
      { id: 'resume', state: 'todo' },
    ];
    // Resume's result was closed before Slurm showed the node back: Resume… got the focus back,
    // then the card went with the host back in production.
    const first = show('c017', { steps });
    act(() => within(row(5)).getByRole('button', { name: 'Resume…' }).focus());
    first.gone();
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
    cleanup();

    // The focus was not in the card: the card going leaves it where it is.
    const second = show('c017', { steps });
    expect(document.body).toHaveFocus();
    second.gone();
    expect(document.body).toHaveFocus();
  });

  it('names each step row "Step N, state: title" for a screen reader, with the mark hidden', () => {
    show('c017', {
      steps: [
        {
          id: 'record',
          state: 'done',
          record: { kind: 'note', text: 'x', by: 'jdoe', at: 1, removed: null },
        },
        { id: 'probe', state: 'todo' },
        { id: 'ack', state: 'todo' },
      ],
    });
    // An ordered list: a screen reader says the position of each step.
    expect(screen.getByRole('list', { name: 'Steps' }).tagName).toBe('OL');
    // A step done has no row: its tick is in the folded line, green, with no number.
    expect(hasRow(1)).toBe(false);
    expect(doneLine().previousElementSibling).toHaveAttribute('data-status', 'done');
    expect(doneLine().previousElementSibling).not.toHaveTextContent('1');
    expect(row(2)).toHaveTextContent(/^2Step 2, next: Probe now: every probe passes/);
    expect(row(3)).toHaveTextContent(/^3Step 3, to do: Acknowledge the error/);
    expect(row(2).querySelector('[aria-hidden="true"]')).toHaveTextContent('2');
    // The next step is filled with the accent.
    expect(row(2).querySelector('[aria-hidden="true"]')).toHaveAttribute('data-status', 'active');
  });

  it('says the state of the step in flight as running', () => {
    show('c017', {
      steps: [
        {
          id: 'record',
          state: 'done',
          record: { kind: 'note', text: 'x', by: 'jdoe', at: 1, removed: null },
        },
        { id: 'probe', state: 'todo' },
      ],
      running: { kind: 'back', step: 'probe' },
    });
    expect(row(2)).toHaveTextContent(/^Step 2, running: Probe now: every probe passesProbing…/);
  });
});
