import { Modal, toast } from '@sckyzo/cosmos-react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ActionDialog } from './ActionDialog';
import { nameOf, systemsOf, type ActionItem, type DialogKey } from './actionText';
import { dialogSource, itemOf, jobOf, names, SENT_AT } from './fixtures/dialog';
import type { ActionJob } from '../../data/model';
import { fold } from '../../data/nodeset';
import { BATCH_GAP_MS, batchesOf, callName, racksOf } from './guards';
import { ResultView } from './ResultView';
import { NOT_SENT_ROLE, type SentAction } from './useBatches';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    dismiss: vi.fn(),
  }),
}));

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

const FOUR = ['c301', 'c302', 'c303', 'c304'];
const REASON = 'HostHighTemperature in rack r10, checking the cooling';
const DRAINED = { ok: true, detail: 'drained' };
const REFUSED = { ok: false, detail: 'Slurm refused: the node is in reservation maint_r04' };

type DialogSent = SentAction & { key: DialogKey };
const sentDrain = (hosts = FOUR): DialogSent => ({
  id: 'j-1',
  key: 'drain',
  hosts,
  reason: REASON,
  by: 'jdoe',
  sentAt: SENT_AT,
  jobs: ['j-1'],
  batches: null,
  maintenance: null,
  asking: false,
  answered: null,
});

/** The result alone, in its dialog, for a drain sent as job j-1. */
function mountResult(sent = sentDrain(), resultNote?: ReactNode) {
  const harness = dialogSource();
  const onRetry = vi.fn();
  const onClose = vi.fn();
  render(
    harness.wrap(
      <Modal open onClose={onClose}>
        <ResultView
          sent={sent}
          name={nameOf(sent.key)}
          systems={systemsOf(sent.key)}
          call={callName(sent.key)}
          again={(hosts) => () => onRetry(hosts)}
          onClose={onClose}
          resultNote={resultNote}
        />
      </Modal>
    )
  );
  const publish = (results: Parameters<typeof jobOf>[2]) =>
    act(() => harness.publish([jobOf('j-1', sent.hosts, results)]));
  return { ...harness, onRetry, onClose, publish, publishJobs: harness.publish };
}

/** The dialog, sent with its prefill: the result it turns into, and the packs behind it. */
function mountSent(
  item: ActionItem = itemOf('drain', FOUR),
  confirm = 'Drain 4 nodes',
  typed?: string
) {
  const harness = dialogSource();
  const onClose = vi.fn();
  const ui = (open: boolean) =>
    harness.wrap(
      open ? <ActionDialog item={item} context={null} prefill={REASON} onClose={onClose} /> : null,
      'admin'
    );
  const view = render(ui(true));
  if (typed !== undefined) {
    fireEvent.change(screen.getByRole('textbox', { name: /^Type/ }), { target: { value: typed } });
  }
  fireEvent.click(screen.getByRole('button', { name: confirm }));
  /** Closes the dialog; the Shell, which sends the rest, stays. */
  const hide = () => view.rerender(ui(false));
  return { ...harness, onClose, hide };
}

const dialog = () => screen.getByRole('dialog');
const button = (name: string | RegExp) => within(dialog()).getByRole('button', { name });
const noButton = (name: string | RegExp) =>
  expect(within(dialog()).queryByRole('button', { name })).not.toBeInTheDocument();
/** The box of the nodes at one point, by the words at its head. */
const box = (why: string | RegExp) => within(dialog()).getByRole('group', { name: why });
/** How many nodes are at each point, as the line under the bar says it. */
const counts = () =>
  within(screen.getByRole('list', { name: 'Nodes by state' }))
    .getAllByRole('listitem')
    .map((li) => li.textContent);

describe('ResultView', () => {
  it('a box per group of nodes: failed at once under its reason, running, and the done ones in a line; Retry once all ended', () => {
    const { publish, onRetry } = mountResult();
    publish({ c301: DRAINED, c302: REFUSED });
    expect(dialog()).toHaveAccessibleName('Drain: 1 of 4 done');
    expect(dialog()).toHaveAccessibleDescription('Slurm · asked by you · now');
    expect(counts()).toEqual(['Failed 1', 'Done 1', 'Running 2']);

    expect(box(REFUSED.detail)).toHaveTextContent(/^1 node/);
    expect(box('Running')).toHaveTextContent('2 nodesRunningc[303-304]');
    expect(dialog()).toHaveTextContent('1 node done');
    // A retry is a new result: while c303 and c304 run, it would hide the one being watched.
    noButton(/^Retry/);

    publish({ c301: DRAINED, c302: REFUSED, c303: DRAINED, c304: DRAINED });
    expect(dialog()).toHaveAccessibleName('Drain: 1 of 4 failed');
    expect(counts()).toEqual(['Failed 1', 'Done 3']);
    fireEvent.click(button('Retry c302'));
    expect(onRetry).toHaveBeenCalledExactlyOnceWith(['c302']);
  });

  it('never gives a count while the pack has said nothing of any node', () => {
    const { publish } = mountResult();
    publish({});
    expect(dialog()).toHaveAccessibleName('Drain: running on 4 nodes');
    expect(counts()).toEqual(['Running 4']);
    expect(box('Running: the results come when it ends')).toHaveTextContent('c[301-304]');
    expect(dialog()).not.toHaveTextContent(/done|Failed/);
  });

  it('a node that is not one of many is named by the title alone, with no bar', () => {
    const { publish } = mountResult(sentDrain(['c301']));
    expect(dialog()).toHaveAccessibleName('Drain: running on c301');
    expect(screen.queryByRole('list', { name: 'Nodes by state' })).toBeNull();
    publish({ c301: REFUSED });
    expect(dialog()).toHaveAccessibleName('Drain: c301 failed');
    expect(button('Retry c301')).toBeInTheDocument();
  });

  it('two reasons: a Retry for each, and one for all that failed', () => {
    const { publish, onRetry } = mountResult();
    const BUSY = { ok: false, detail: 'no answer after 30 s' };
    publish({ c301: REFUSED, c302: REFUSED, c303: BUSY, c304: DRAINED });
    expect(dialog()).toHaveAccessibleName('Drain: 3 of 4 failed');
    fireEvent.click(within(box(REFUSED.detail)).getByRole('button', { name: 'Retry the 2' }));
    fireEvent.click(within(box(BUSY.detail)).getByRole('button', { name: 'Retry c303' }));
    fireEvent.click(button('Retry the 3 failed'));
    expect(onRetry.mock.calls).toEqual([
      [['c301', 'c302']],
      [['c303']],
      [['c301', 'c302', 'c303']],
    ]);
    expect(button('Open the 3 in Hosts')).toBeInTheDocument();
  });
  it('an action with no pack job is done on every node at once, with what Alertmanager answered', () => {
    mountResult({
      ...sentDrain(['c301', 'c302', 'c303']),
      id: '3f2a1b2c-0000',
      key: 'expireSilence',
      jobs: [],
      answered: {
        c301: 'Silence 3f2a1b2c… expired',
        c302: 'Silences 3f2a1b2c…, 9b1c0000… expired',
        c303: 'Silence 3f2a1b2c… expired',
      },
    });
    expect(dialog()).toHaveAccessibleName('Expire silence: 3 of 3 done');
    expect(dialog()).toHaveAccessibleDescription(/^Alertmanager · /);
    expect(counts()).toEqual(['Failed 0', 'Done 3']);
    expect(dialog()).toHaveTextContent('Silence 3f2a1b2c… expired: c[301,303]');
    expect(dialog()).toHaveTextContent('Silences 3f2a1b2c…, 9b1c0000… expired: c302');
    expect(screen.getByRole('status')).toHaveTextContent('3 of 3 done');
    noButton(/^Retry/);
  });

  /** 9 nodes in two batches, whose second did not go, for `refused`. */
  const leftBehind = (refused: string): DialogSent => ({
    ...sentDrain(names(9)),
    key: 'powerReset',
    batches: [
      { hosts: names(8), due: SENT_AT, sentAt: SENT_AT, job: 'j-1', refused: null },
      { hosts: names(1, 9), due: SENT_AT + BATCH_GAP_MS, sentAt: null, job: null, refused },
    ],
  });
  const RESET = Object.fromEntries(names(8).map((h) => [h, { ok: true, detail: 'reset' }]));

  it('a batch that a change of role kept back did not fail: not sent, with why, and the result ends', () => {
    const { publish, onRetry } = mountResult(leftBehind(NOT_SENT_ROLE));
    publish(RESET);
    expect(dialog()).toHaveAccessibleName('Power reset: stopped, 8 of 9 done');
    expect(counts()).toEqual(['Failed 0', 'Done 8', 'Not sent 1']);
    fireEvent.click(within(box(NOT_SENT_ROLE)).getByRole('button', { name: 'Send it' }));
    expect(onRetry).toHaveBeenCalledExactlyOnceWith(['c009']);
  });

  it('a batch that its pack refused failed, for the reason of the pack', () => {
    const { publish } = mountResult(leftBehind('Already in a running job'));
    publish(RESET);
    expect(dialog()).toHaveAccessibleName('Power reset: 1 of 9 failed');
    expect(dialog()).toHaveAccessibleDescription(/ · 1 of 2 batches sent$/);
    expect(box('Already in a running job')).toHaveTextContent('Retry c009');
  });

  /** 101 nodes to reset, in 3 batches, sent from the dialog: the batches, and a job done on one. */
  function mountBatches() {
    vi.useFakeTimers();
    const mounted = mountSent(itemOf('powerReset', names(101)), 'Power reset 101 nodes', '101');
    const batches = batchesOf(
      'powerReset',
      names(101),
      racksOf(mounted.source.getSnapshot().hosts)
    );
    const jobs: ActionJob[] = [];
    /** Batch `n` ends, every node reset but the ones that `failed` names. */
    const end = (n: number, failed: string[] = []) => {
      const hosts = batches[n - 1]!;
      const results = hosts.map((h) =>
        failed.includes(h)
          ? [h, { ok: false, detail: 'the BMC does not answer' }]
          : [h, { ok: true, detail: 'reset' }]
      );
      const over = { pack: 'operation', action: 'power reset' } as const;
      jobs.unshift(jobOf(`j-power-${n}`, hosts, Object.fromEntries(results), over));
      act(() => mounted.publish([...jobs]));
    };
    const play = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
    return { ...mounted, batches, end, play };
  }

  it('a batched power change shows a failure at once, and offers no Retry while a batch is left to go', () => {
    const { batches, end, play } = mountBatches();
    const bad = batches[0]![0]!;
    end(1, [bad]);
    expect(box('the BMC does not answer')).toHaveTextContent(bad);
    // The batches go on in the Shell: a Retry now would swap their progress for its own result.
    noButton(/^Retry/);

    play(BATCH_GAP_MS);
    end(2);
    play(BATCH_GAP_MS);
    end(3);
    expect(dialog()).toHaveAccessibleName('Power reset: 1 of 101 failed');
    expect(button(`Retry ${bad}`)).toBeInTheDocument();
  });
  it('while it is open, it says how a batched power change goes, and no toast does', () => {
    const { end, play } = mountBatches();
    end(1);
    play(BATCH_GAP_MS);
    expect(screen.getByRole('button', { name: 'Stop the rest' })).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('the last batch goes with no toast while it is open, and with its own once it is closed', () => {
    const { end, play } = mountBatches();
    for (const n of [1, 2]) {
      end(n);
      play(BATCH_GAP_MS);
    }
    expect(toast.success).not.toHaveBeenCalled();
    cleanup();
    vi.clearAllMocks();

    const other = mountBatches();
    other.end(1);
    other.hide();
    other.play(BATCH_GAP_MS);
    other.end(2);
    other.play(BATCH_GAP_MS);
    expect(vi.mocked(toast.success).mock.calls.map(([title]) => title)).toEqual([
      expect.stringMatching(/, batch 3 of 3$/),
    ]);
  });

  it('a batch refused while it is open is said in the window alone', () => {
    const { packs, end, play } = mountBatches();
    vi.mocked(packs.power).mockImplementation(() => {
      throw new Error('Already in a running job');
    });
    end(1);
    play(BATCH_GAP_MS);
    expect(box('Already in a running job')).toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it.each([
    ['open', []],
    ['closed', ['Start maintenance on 4 nodes']],
  ])('a take-out with its window %s: toasts %j', (state, said) => {
    const { packs, publish, hide } = mountSent(itemOf('takeOut', FOUR), 'Take out 4 nodes');
    // The window says that it started.
    expect(toast.success).not.toHaveBeenCalled();
    if (state === 'closed') hide();
    act(() =>
      publish([jobOf('j-drain-1', FOUR, Object.fromEntries(FOUR.map((h) => [h, DRAINED])))])
    );
    expect(packs.maintStart).toHaveBeenCalledTimes(1);
    expect(vi.mocked(toast.success).mock.calls.map(([title]) => title)).toEqual(said);
  });

  it('keeps what the first jobs did once the pack forgets them', () => {
    const { batches, end, play, publish } = mountBatches();
    end(1, [batches[0]![0]!]);
    play(BATCH_GAP_MS);
    // The pack's list is bounded: the oldest jobs leave it.
    act(() => publish([]));
    expect(box('the BMC does not answer')).toHaveTextContent(batches[0]![0]!);
    expect(counts()).toEqual(['Failed 1', 'Done 49', 'Running 50', 'Not sent yet 1']);
  });

  it('Stop the rest: the nodes left are not sent, not failed, and can go again', () => {
    const { packs, batches, end, play } = mountBatches();
    end(1);
    const unsent = batches.slice(1).flat();
    fireEvent.click(button('Stop the rest'));
    play(10 * BATCH_GAP_MS);
    expect(packs.power).toHaveBeenCalledTimes(1);
    expect(dialog()).toHaveAccessibleName('Power reset: stopped, 50 of 101 done');
    expect(dialog()).toHaveAccessibleDescription(/ · 1 of 3 batches sent$/);
    expect(counts()).toEqual(['Failed 0', 'Done 50', 'Not sent 51']);
    expect(box('Not sent: you stopped the rest.')).toHaveTextContent(fold(unsent));
    noButton('Stop the rest');
    noButton(/^Retry/);
    expect(button('Close')).toHaveFocus();
    // Above 16 nodes, the count is asked again.
    fireEvent.click(button('Send them'));
    expect(dialog()).toHaveAccessibleName('Power reset 51 nodes');
    expect(screen.getByRole('textbox', { name: /^Type 51 to confirm/ })).toHaveFocus();
  });

  it('stopped while a batch runs: Send them waits for its end', () => {
    const { end } = mountBatches();
    fireEvent.click(button('Stop the rest'));
    expect(dialog()).toHaveAccessibleName('Power reset: stopped, 50 of 101 nodes sent');
    noButton('Send them');
    end(1);
    expect(button('Send them')).toBeInTheDocument();
  });
  it('Stop the rest is beside what goes next, out of what scrolls', () => {
    mountBatches();
    const stop = button('Stop the rest');
    expect(stop.parentElement).toHaveTextContent(
      'Batch 1 of 3 is running. The next one goes at 11:21:10.'
    );
    const running = box('Running: batch 1');
    expect(stop.compareDocumentPosition(running)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    // The boxes scroll in the body of the dialog, next to its top.
    expect(running.parentElement).not.toContainElement(stop);
  });
  it('the last batch goes while Stop the rest has the focus: Close takes it', () => {
    const { end, play } = mountBatches();
    end(1);
    play(BATCH_GAP_MS);
    end(2);
    act(() => screen.getByRole('button', { name: 'Stop the rest' }).focus());
    play(BATCH_GAP_MS);
    expect(screen.queryByRole('button', { name: 'Stop the rest' })).toBeNull();
    expect(document.activeElement?.textContent).toBe('Close');
  });

  it('after a long sleep, the nodes that did not go ask, as the toast does', () => {
    const { packs, batches, end } = mountBatches();
    end(1);
    act(() => {
      vi.setSystemTime(Date.now() + 60 * 60_000);
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(dialog()).toHaveAccessibleName('Power reset: 50 of 101 done');
    expect(dialog()).toHaveAccessibleDescription(/ · 1 of 3 batches sent$/);
    expect(counts()).toEqual(['Failed 0', 'Done 50', 'Not sent 51']);
    const asked = box('Not sent: this tab was asleep.');
    expect(asked).toHaveTextContent(fold(batches.slice(1).flat()));
    // Send them first, as in the toast.
    expect(
      within(asked)
        .getAllByRole('button')
        .map((b) => b.textContent)
        .slice(0, 2)
    ).toEqual(['Send them', 'Leave them']);
    noButton('Stop the rest');
    fireEvent.click(button('Send them'));
    expect(packs.power).toHaveBeenCalledTimes(2);
    noButton('Send them');
    expect(button('Stop the rest')).toBeInTheDocument();
    expect(button('Close')).toHaveFocus();
  });

  it('Leave them, after a long sleep: not sent, as Stop the rest', () => {
    const { packs, end } = mountBatches();
    end(1);
    act(() => {
      vi.setSystemTime(Date.now() + 60 * 60_000);
      document.dispatchEvent(new Event('visibilitychange'));
    });
    fireEvent.click(button('Leave them'));
    expect(packs.power).toHaveBeenCalledTimes(1);
    expect(dialog()).toHaveAccessibleName('Power reset: stopped, 50 of 101 done');
  });

  it('a power off goes in parts, which have no time', () => {
    vi.useFakeTimers();
    mountSent(itemOf('powerOff', names(201)), 'Power off 201 nodes', '201');
    expect(dialog()).toHaveAccessibleName('Power off: running, 200 of 201 nodes sent');
    expect(dialog()).toHaveAccessibleDescription(/ · 2 parts of 200$/);
    expect(dialog()).toHaveTextContent(
      'Part 1 of 2 is running. The next one goes when this one ends.'
    );
    expect(box('Running: part 1')).toHaveTextContent('c[001-200]');
    expect(box('Not sent yet: part 2')).toHaveTextContent('c201');
  });

  it('Retry the 2 sends them with the same reason', () => {
    const { packs, publish } = mountSent();
    expect(packs.drain).toHaveBeenCalledExactlyOnceWith(FOUR, REASON, 'jdoe');
    act(() =>
      publish([
        jobOf('j-drain-1', FOUR, { c301: DRAINED, c302: DRAINED, c303: REFUSED, c304: REFUSED }),
      ])
    );
    expect(dialog()).toHaveAccessibleName('Drain: 2 of 4 failed');
    // One reason: its box has the buttons, and the foot has Close alone.
    noButton(/failed$/);
    const again = button('Retry the 2');
    again.focus();
    fireEvent.click(again);
    expect(packs.drain).toHaveBeenCalledTimes(2);
    expect(packs.drain).toHaveBeenLastCalledWith(['c303', 'c304'], REASON, 'jdoe');
    // A new action, with its own result. Retry went with the old one: Close takes the focus.
    expect(dialog()).toHaveAccessibleName('Drain: running on 2 nodes');
    expect(document.activeElement?.textContent).toBe('Close');
  });

  it('a retry the pack refuses brings the form back, with its message', () => {
    const { packs, publish, recordAction } = mountSent();
    act(() =>
      publish([
        jobOf('j-drain-1', FOUR, { c301: DRAINED, c302: DRAINED, c303: REFUSED, c304: REFUSED }),
      ])
    );
    vi.mocked(packs.drain).mockImplementation(() => {
      throw new Error('Already in a running job, wait for its end: c303');
    });
    recordAction.mockClear();
    fireEvent.click(button('Retry the 2'));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Already in a running job, wait for its end: c303'
    );
    expect(toast.error).not.toHaveBeenCalled();
    expect(recordAction).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Drain 2 nodes' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /^Reason/ })).toHaveValue(REASON);
    expect(screen.getByRole('textbox', { name: /^Reason/ })).toHaveFocus();
  });

  it('a retry of 17 nodes asks the count again', () => {
    const { packs, publish } = mountSent(itemOf('drain', names(17)), 'Drain 17 nodes', '17');
    expect(packs.drain).toHaveBeenCalledTimes(1);
    act(() =>
      publish([
        jobOf('j-drain-1', names(17), Object.fromEntries(names(17).map((h) => [h, REFUSED]))),
      ])
    );
    fireEvent.click(button('Retry the 17'));
    // Back to the form, on the failed nodes, with the same reason: nothing sent yet.
    expect(packs.drain).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('textbox', { name: /^Reason/ })).toHaveValue(REASON);
    const typed = screen.getByRole('textbox', { name: /^Type 17 to confirm/ });
    expect(typed).toHaveValue('');
    expect(typed).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Drain 17 nodes' })).toBeDisabled();
    fireEvent.change(typed, { target: { value: '17' } });
    fireEvent.click(screen.getByRole('button', { name: 'Drain 17 nodes' }));
    expect(packs.drain).toHaveBeenCalledTimes(2);
    expect(packs.drain).toHaveBeenLastCalledWith(names(17), REASON, 'jdoe');
  });

  it('a node the job ended without a result for reads failed, so the result finishes', () => {
    const { onRetry, publishJobs } = mountResult();
    act(() =>
      publishJobs([
        jobOf(
          'j-1',
          FOUR,
          { c301: DRAINED, c302: DRAINED, c303: DRAINED },
          {
            state: 'failed',
            ended: SENT_AT,
          }
        ),
      ])
    );
    expect(box('The job ended with no result for this node.')).toHaveTextContent('c304');
    expect(screen.getAllByRole('status').at(-1)).toHaveTextContent('1 of 4 failed');
    fireEvent.click(button('Retry c304'));
    expect(onRetry).toHaveBeenCalledExactlyOnceWith(['c304']);
    expect(screen.getByRole('button', { name: 'Open c304' })).toBeInTheDocument();
  });

  it('Open c304 when one failed', () => {
    const { publish, onClose } = mountResult();
    publish({ c301: DRAINED, c302: DRAINED, c303: DRAINED, c304: REFUSED });
    noButton(/^Retry the/);
    fireEvent.click(screen.getByRole('button', { name: 'Open c304' }));
    expect(onClose).toHaveBeenCalled();
    expect(screen.getByTestId('location')).toHaveTextContent('/hosts/c304');
  });

  it('a reason per node makes 50 boxes, then one for the rest', () => {
    const hosts = names(60);
    const { publish, onRetry } = mountResult(sentDrain(hosts));
    publish(Object.fromEntries(hosts.map((h, i) => [h, { ok: false, detail: `error ${i} here` }])));
    expect(within(dialog()).getAllByRole('group')).toHaveLength(51);
    fireEvent.click(within(box('10 other reasons')).getByRole('button', { name: 'Retry the 10' }));
    expect(onRetry).toHaveBeenCalledExactlyOnceWith(names(10, 51));
  });

  it('keeps the focus in a box when a second node fails for its reason', () => {
    const { publish } = mountResult();
    const detail = (host: string) => ({ ok: false, detail: `${host} is not a node` });
    publish({ c302: detail('c302') });
    button('Open c302').focus();
    const before = within(dialog()).getByText(/is not a node/);
    publish({ c302: detail('c302'), c303: detail('c303') });
    expect(before).toBeInTheDocument();
    expect(document.activeElement).not.toBe(document.body);
  });

  it('the reason given, and no line of the Journal', () => {
    mountResult();
    expect(dialog()).toHaveTextContent(`Reason given: "${REASON}"`);
    expect(dialog()).not.toHaveTextContent('Journal');
  });

  it('a job that ended with no result for any node says so, and none of them failed', () => {
    const { publishJobs } = mountResult();
    const message = 'the worker restarted';
    act(() => publishJobs([jobOf('j-1', FOUR, {}, { state: 'failed', ended: SENT_AT, message })]));
    expect(dialog()).toHaveAccessibleName('Drain: no result for the 4 nodes');
    expect(counts()).toEqual(['No result 4']);
    expect(dialog()).toHaveTextContent(message);
    // Some may have been done: their state is to be read first.
    noButton(/^Retry/);
    expect(button('Open in Hosts')).toBeInTheDocument();
  });

  it('the status is read once, at the end', () => {
    const { publish } = mountResult();
    // The one live region: the wheels say nothing.
    expect(screen.getByRole('status')).toHaveTextContent('');
    publish({ c301: DRAINED, c302: DRAINED });
    expect(screen.getByRole('status')).toHaveTextContent('');
    publish({ c301: DRAINED, c302: DRAINED, c303: DRAINED, c304: DRAINED });
    expect(screen.getByRole('status')).toHaveTextContent('4 of 4 done');
    expect(dialog()).toHaveAccessibleName('Drain: 4 of 4 done');
  });

  it('says which batch runs and when the others go, and follows them as they are sent', () => {
    const { packs, batches, end, play } = mountBatches();
    expect(packs.power).toHaveBeenCalledExactlyOnceWith(batches[0], 'reset', 'jdoe');
    expect(dialog()).toHaveAccessibleName('Power reset: running, 50 of 101 nodes sent');
    expect(dialog()).toHaveAccessibleDescription(/ · 3 batches of 50$/);
    expect(box('Running: batch 1')).toHaveTextContent(fold(batches[0]!));
    expect(box('Not sent yet: batch 2 at 11:21:10, batch 3 at 11:21:20')).toHaveTextContent(
      fold(batches.slice(1).flat())
    );

    // Batch 1 has ended, and batch 2 waits for its time.
    end(1);
    expect(dialog()).toHaveAccessibleName('Power reset: 50 of 101 done');
    expect(dialog()).toHaveTextContent('Batch 1 of 3 has ended. The next one goes at 11:21:10.');

    // Batch 2 goes as job j-power-2: its results come from that job.
    play(BATCH_GAP_MS);
    expect(packs.power).toHaveBeenCalledTimes(2);
    expect(box('Running: batch 2')).toBeInTheDocument();
    end(2);
    expect(dialog()).toHaveAccessibleName('Power reset: 100 of 101 done');
  });
  it("Start maintenance refused on a node put in maintenance since: a box with the pack's detail, and Retry sends it again", () => {
    const { packs, publish } = mountSent(
      itemOf('maintStart', FOUR),
      'Start maintenance on 4 nodes'
    );
    expect(packs.maintStart).toHaveBeenCalledExactlyOnceWith(FOUR, REASON, 'jdoe');
    const STARTED = { ok: true, detail: 'maintenance started' };
    // The pack's own words (src/sim/supervision.ts): alice took c303 between the form and the send.
    const TAKEN = {
      ok: false,
      detail: 'c303 is already in maintenance (since 2026-12-17T11:15:00+00:00, by alice)',
    };
    act(() =>
      publish([
        jobOf(
          'j-maint-start-1',
          FOUR,
          { c301: STARTED, c302: STARTED, c303: TAKEN, c304: STARTED },
          { pack: 'supervision', action: 'maintenance start' }
        ),
      ])
    );
    expect(dialog()).toHaveAccessibleName('Start maintenance: 1 of 4 failed');

    fireEvent.click(within(box(TAKEN.detail)).getByRole('button', { name: 'Retry c303' }));
    expect(packs.maintStart).toHaveBeenCalledTimes(2);
    expect(packs.maintStart).toHaveBeenLastCalledWith(['c303'], REASON, 'jdoe');
    expect(dialog()).toHaveAccessibleName('Start maintenance: running on c303');
  });

  it('a take-out says which of its two steps runs, and its nodes are done once maintenance started', () => {
    const { packs, publish } = mountSent(itemOf('takeOut', FOUR), 'Take out 4 nodes');
    expect(packs.drain).toHaveBeenCalledExactlyOnceWith(FOUR, REASON, 'jdoe');
    const drain = (results: Parameters<typeof jobOf>[2]) => jobOf('j-drain-1', FOUR, results);
    expect(dialog()).toHaveAccessibleName('Take out of production: running on 4 nodes');
    expect(dialog()).toHaveAccessibleDescription(/^Slurm and Supervision · /);

    act(() => publish([drain({ c301: DRAINED, c302: REFUSED })]));
    expect(dialog()).toHaveTextContent(
      'Step 1 of 2: Slurm drains the nodes. Their maintenance starts when this ends.'
    );
    expect(counts()).toEqual(['Failed 1', 'Done 0', 'Running 2', 'Drained 1']);
    expect(box('Draining in Slurm')).toHaveTextContent('c[303-304]');
    expect(box('Drained, maintenance next')).toHaveTextContent('c301');
    expect(box(REFUSED.detail)).toHaveTextContent('c302');

    // The drain ended: maintenance goes to the three it took, and they wait for it.
    const drained = drain({ c301: DRAINED, c302: REFUSED, c303: DRAINED, c304: DRAINED });
    act(() => publish([drained]));
    expect(packs.maintStart).toHaveBeenCalledExactlyOnceWith(
      ['c301', 'c303', 'c304'],
      REASON,
      'jdoe'
    );
    expect(dialog()).toHaveTextContent('Step 2 of 2: Supervision starts their maintenance.');
    expect(box('Starting their maintenance')).toHaveTextContent('c[301,303-304]');
    // A node waits for maintenance: no Retry yet, as for any node left to wait for.
    noButton(/^Retry/);

    const STARTED = { ok: true, detail: 'maintenance started' };
    const maintenance = (results: Parameters<typeof jobOf>[2]) =>
      jobOf('j-maint-start-2', ['c301', 'c303', 'c304'], results, {
        pack: 'supervision',
        action: 'maintenance start',
      });
    act(() => publish([drained, maintenance({ c301: STARTED })]));
    expect(counts()).toEqual(['Failed 1', 'Done 1', 'Running 2']);

    act(() => publish([drained, maintenance({ c301: STARTED, c303: STARTED, c304: STARTED })]));
    expect(dialog()).toHaveAccessibleName('Take out of production: 1 of 4 failed');
    expect(dialog()).not.toHaveTextContent('Step');
    expect(button('Retry c302')).toBeInTheDocument();
  });

  it('a Retry of a take-out runs the chain again: a new drain, then its own maintenance', () => {
    const { packs, publish, recordAction } = mountSent(itemOf('takeOut', FOUR), 'Take out 4 nodes');
    const STARTED = { ok: true, detail: 'maintenance started' };
    const maintenance = (id: string, hosts: string[]) =>
      jobOf(id, hosts, Object.fromEntries(hosts.map((h) => [h, STARTED])), {
        pack: 'supervision',
        action: 'maintenance start',
      });
    const drained = jobOf('j-drain-1', FOUR, {
      c301: DRAINED,
      c302: REFUSED,
      c303: DRAINED,
      c304: DRAINED,
    });
    act(() => publish([drained]));
    act(() => publish([drained, maintenance('j-maint-start-2', ['c301', 'c303', 'c304'])]));

    fireEvent.click(button('Retry c302'));
    expect(packs.drain).toHaveBeenCalledTimes(2);
    expect(packs.drain).toHaveBeenLastCalledWith(['c302'], REASON, 'jdoe');
    // A new take-out, with its own entry and its own result.
    expect(recordAction).toHaveBeenCalledTimes(2);
    expect(recordAction).toHaveBeenLastCalledWith(
      { hosts: ['c302'], action: 'Take out of production', text: REASON },
      'jdoe'
    );
    expect(dialog()).toHaveAccessibleName('Take out of production: running on c302');

    // Its drain ends: the runner follows it as the first, and maintenance goes to c302.
    const again = jobOf('j-drain-3', ['c302'], { c302: DRAINED });
    act(() => publish([again]));
    expect(packs.maintStart).toHaveBeenCalledTimes(2);
    expect(packs.maintStart).toHaveBeenLastCalledWith(['c302'], REASON, 'jdoe');
    expect(box('Starting its maintenance')).toBeInTheDocument();
    act(() => publish([again, maintenance('j-maint-start-4', ['c302'])]));
    expect(dialog()).toHaveAccessibleName('Take out of production: c302 done');
  });

  it("a take-out's maintenance that a change of role kept back: drained, and not failed", () => {
    const { publish } = mountResult({
      ...sentDrain(),
      key: 'takeOut',
      maintenance: { job: null, refused: NOT_SENT_ROLE },
    });
    publish({ c301: DRAINED, c302: REFUSED, c303: DRAINED, c304: DRAINED });
    expect(box(/^Drained, but their maintenance was not sent/)).toHaveTextContent('c[301,303-304]');
    expect(box(REFUSED.detail)).toHaveTextContent('c302');
    expect(dialog()).toHaveAccessibleName('Take out of production: stopped, 1 of 4 failed');
  });

  it("the caller's note follows the reason", () => {
    mountResult(sentDrain(), 'c[301-304] are now assigned to you.');
    const note = screen.getByText('c[301-304] are now assigned to you.');
    expect(screen.getByText(/^Reason given:/).nextElementSibling).toBe(note);
  });
});
