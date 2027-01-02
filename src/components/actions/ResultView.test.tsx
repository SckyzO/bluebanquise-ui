import { Modal, toast } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { ActionDialog } from './ActionDialog';
import type { ActionItem } from './actionText';
import { dialogSource, itemOf, jobOf, names, SENT_AT } from './fixtures/dialog';
import type { ActionJob } from '../../data/model';
import { BATCH_GAP_MS, batchesOf, racksOf } from './guards';
import { ResultView, type DialogSent } from './ResultView';
import { NOT_SENT_ROLE } from './useBatches';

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
        <ResultView sent={sent} onRetry={onRetry} onClose={onClose} resultNote={resultNote} />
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
  render(
    harness.wrap(
      <ActionDialog item={item} context={null} prefill={REASON} onClose={onClose} />,
      'admin'
    )
  );
  if (typed !== undefined) {
    fireEvent.change(screen.getByRole('textbox', { name: /^Type/ }), { target: { value: typed } });
  }
  fireEvent.click(screen.getByRole('button', { name: confirm }));
  return { ...harness, onClose };
}

const row = (host: string) =>
  within(screen.getByRole('list', { name: 'Nodes' }))
    .getAllByRole('listitem')
    .find((li) => li.firstChild?.textContent === host)!;

describe('ResultView', () => {
  it('a row per node: done with its detail, failed, a spinner while running; Retry once all ended', () => {
    const { publish, onRetry } = mountResult();
    publish({ c301: DRAINED, c302: REFUSED });
    expect(screen.getByRole('dialog', { name: 'Drain 4 nodes: 1 of 4 done' })).toBeInTheDocument();
    expect(screen.getByText('Sent at 11:21 UTC by jdoe')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25');

    expect(row('c301')).toHaveTextContent('c301Done: drained');
    expect(row('c302')).toHaveTextContent(`c302Failed: ${REFUSED.detail}`);
    // A retry is a new result: while c303 and c304 run, it would hide the one being watched.
    expect(within(row('c302')).queryByRole('button')).not.toBeInTheDocument();
    expect(row('c303')).toHaveTextContent('c303Not done yet');
    expect(within(row('c303')).queryByRole('button')).not.toBeInTheDocument();

    publish({ c301: DRAINED, c302: REFUSED, c303: DRAINED, c304: DRAINED });
    expect(row('c302')).toHaveTextContent(`c302Failed: ${REFUSED.detail}Retry`);
    fireEvent.click(within(row('c302')).getByRole('button', { name: 'Retry c302' }));
    expect(onRetry).toHaveBeenCalledExactlyOnceWith(['c302']);
  });

  it('an action with no pack job is done on every node at once, with what Alertmanager answered', () => {
    mountResult({
      ...sentDrain(['c301', 'c302']),
      id: '3f2a1b2c-0000',
      key: 'expireSilence',
      jobs: [],
      answered: {
        c301: 'Silence 3f2a1b2c… expired',
        c302: 'Silences 3f2a1b2c…, 9b1c0000… expired',
      },
    });
    expect(
      screen.getByRole('dialog', { name: 'Expire silence on 2 nodes: 2 of 2 done' })
    ).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
    expect(row('c301')).toHaveTextContent('c301Done: Silence 3f2a1b2c… expired');
    expect(row('c302')).toHaveTextContent('c302Done: Silences 3f2a1b2c…, 9b1c0000… expired');
    expect(screen.getByRole('status')).toHaveTextContent('2 of 2 done');
    expect(screen.getByText('jdoe expired the silences on c[301-302]')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Retry/ })).not.toBeInTheDocument();
  });

  it('a batch left unsent fails its nodes with why, and ends the result', () => {
    const hosts = names(9);
    const { publish, onRetry } = mountResult({
      ...sentDrain(hosts),
      key: 'powerReset',
      batches: [
        { hosts: names(8), due: SENT_AT, sentAt: SENT_AT, job: 'j-1', refused: null },
        {
          hosts: names(1, 9),
          due: SENT_AT + BATCH_GAP_MS,
          sentAt: null,
          job: null,
          refused: NOT_SENT_ROLE,
        },
      ],
    });
    publish(Object.fromEntries(names(8).map((h) => [h, { ok: true, detail: 'reset' }])));
    expect(row('c009')).toHaveTextContent(`c009Failed: ${NOT_SENT_ROLE}`);
    expect(row('c009')).toHaveAttribute('data-status', 'failed');
    fireEvent.click(within(row('c009')).getByRole('button', { name: 'Retry c009' }));
    expect(onRetry).toHaveBeenCalledExactlyOnceWith(['c009']);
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

  it('a batched power change offers no Retry while a batch is left to go', () => {
    const { batches, end, play } = mountBatches();
    const [bad, other] = [batches[0]![0]!, batches[1]![0]!];
    end(1, [bad]);
    expect(row(bad)).toHaveTextContent(`${bad}Failed: the BMC does not answer`);
    expect(row(other)).toHaveTextContent(`${other}Not done yet: Batch 2 of 3`);
    // The batches go on in the Shell: a Retry now would swap their progress for its own result.
    expect(within(row(bad)).queryByRole('button')).not.toBeInTheDocument();

    play(BATCH_GAP_MS);
    end(2);
    play(BATCH_GAP_MS);
    end(3);
    expect(
      screen.getByRole('dialog', { name: 'Power reset 101 nodes: 100 of 101 done' })
    ).toBeInTheDocument();
    expect(within(row(bad)).getByRole('button', { name: `Retry ${bad}` })).toBeInTheDocument();
  });

  it('while it is open, it says how a batched power change goes, and no toast does', () => {
    const { end, play } = mountBatches();
    end(1);
    play(BATCH_GAP_MS);
    expect(screen.getByRole('button', { name: 'Stop the rest' })).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('keeps what the first jobs did once the pack forgets them', () => {
    const { batches, end, play, publish } = mountBatches();
    end(1, [batches[0]![0]!]);
    play(BATCH_GAP_MS);
    // The pack's list is bounded: the oldest jobs leave it.
    act(() => publish([]));
    expect(row(batches[0]![0]!)).toHaveTextContent('Failed: the BMC does not answer');
    expect(row(batches[0]![1]!)).toHaveTextContent('Done: reset');
  });

  it('Stop the rest leaves the batches left unsent, and gives the focus to Close', () => {
    const { packs, batches, end, play } = mountBatches();
    end(1);
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.click(dialog.getByRole('button', { name: 'Stop the rest' }));
    play(10 * BATCH_GAP_MS);
    expect(packs.power).toHaveBeenCalledTimes(1);
    const left = batches[2]![0]!;
    expect(row(left)).toHaveTextContent(`${left}Failed: Not sent: stopped.`);
    expect(dialog.queryByRole('button', { name: 'Stop the rest' })).toBeNull();
    expect(dialog.getByRole('button', { name: 'Close' })).toHaveFocus();
    // The result has ended: the nodes that were not sent can go again.
    expect(dialog.getByRole('button', { name: 'Retry the 51 failed' })).toBeInTheDocument();
  });

  it('Stop the rest is above the rows, out of what scrolls', () => {
    mountBatches();
    const stop = screen.getByRole('button', { name: 'Stop the rest' });
    expect(stop.parentElement).toContainElement(screen.getByRole('progressbar'));
    const list = screen.getByRole('list', { name: 'Nodes' });
    expect(stop.compareDocumentPosition(list)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    // The list scrolls in the body of the dialog, next to its top.
    expect(list.parentElement!.parentElement).not.toContainElement(stop);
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

  it('after a long sleep, the question and its two answers are together above the rows', () => {
    const { end } = mountBatches();
    end(1);
    act(() => {
      vi.setSystemTime(Date.now() + 60 * 60_000);
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const question = screen.getByText('51 nodes were not sent: this tab was asleep.');
    const answers = within(question.parentElement!).getAllByRole('button');
    // Send them first, as in the toast.
    expect(answers.map((button) => button.textContent)).toEqual(['Send them', 'Leave them']);
    const list = screen.getByRole('list', { name: 'Nodes' });
    expect(question.compareDocumentPosition(list)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(list.parentElement!.parentElement).not.toContainElement(question);
  });

  it('after a long sleep, the result asks as the toast does', () => {
    const { packs, batches, end } = mountBatches();
    end(1);
    act(() => {
      vi.setSystemTime(Date.now() + 60 * 60_000);
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText('51 nodes were not sent: this tab was asleep.')).toBeInTheDocument();
    expect(row(batches[1]![0]!)).toHaveTextContent('Batch 2 of 3, not sent');
    expect(dialog.getByRole('button', { name: 'Leave them' })).toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: 'Send them' }));
    expect(packs.power).toHaveBeenCalledTimes(2);
    expect(dialog.queryByRole('button', { name: 'Send them' })).toBeNull();
    expect(dialog.getByRole('button', { name: 'Stop the rest' })).toBeInTheDocument();
  });

  it('a power off goes in parts, which have no time', () => {
    vi.useFakeTimers();
    mountSent(itemOf('powerOff', names(201)), 'Power off 201 nodes', '201');
    expect(row('c001')).toHaveTextContent('c001Not done yet: Part 1 of 2, at 11:21:00');
    expect(row('c201')).toHaveTextContent(
      'c201Not done yet: Part 2 of 2, once the one before has ended'
    );
  });

  it('Retry the 2 failed sends them with the same reason', () => {
    const { packs, publish } = mountSent();
    expect(packs.drain).toHaveBeenCalledExactlyOnceWith(FOUR, REASON, 'jdoe');
    act(() =>
      publish([
        jobOf('j-drain-1', FOUR, { c301: DRAINED, c302: DRAINED, c303: REFUSED, c304: REFUSED }),
      ])
    );
    expect(screen.getByRole('dialog', { name: 'Drain 4 nodes: 2 of 4 done' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Open/ })).not.toBeInTheDocument();

    const again = screen.getByRole('button', { name: 'Retry the 2 failed' });
    again.focus();
    fireEvent.click(again);
    expect(packs.drain).toHaveBeenCalledTimes(2);
    expect(packs.drain).toHaveBeenLastCalledWith(['c303', 'c304'], REASON, 'jdoe');
    // A new action, with its own result. Retry went with the old one: Close takes the focus.
    expect(screen.getByRole('dialog', { name: 'Drain 2 nodes: 0 of 2 done' })).toBeInTheDocument();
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
    fireEvent.click(screen.getByRole('button', { name: 'Retry the 2 failed' }));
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
    fireEvent.click(screen.getByRole('button', { name: 'Retry the 17 failed' }));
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
    expect(row('c304')).toHaveTextContent(
      'c304Failed: The job ended with no result for this node.'
    );
    expect(screen.getByRole('status')).toHaveTextContent('3 of 4 done');
    fireEvent.click(within(row('c304')).getByRole('button', { name: 'Retry c304' }));
    expect(onRetry).toHaveBeenCalledExactlyOnceWith(['c304']);
    expect(screen.getByRole('button', { name: 'Open c304' })).toBeInTheDocument();
  });

  it('Open c304 when one failed', () => {
    const { publish, onClose } = mountResult();
    publish({ c301: DRAINED, c302: DRAINED, c303: DRAINED, c304: REFUSED });
    expect(screen.queryByRole('button', { name: /^Retry the/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open c304' }));
    expect(onClose).toHaveBeenCalled();
    expect(screen.getByTestId('location')).toHaveTextContent('/hosts/c304');
  });

  it('96 done rows scroll in the dialog, whose body is a tab stop while it scrolls', () => {
    // jsdom lays nothing out: the body, around the box of the list, gets its height, and the rows
    // overflow it.
    const holdsRows = (el: Element) =>
      el.querySelector(':scope > div > ul[aria-label="Nodes"]') !== null;
    const content = vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function (
      this: Element
    ) {
      return holdsRows(this) ? 3000 : 0;
    });
    const client = vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function (
      this: Element
    ) {
      return holdsRows(this) ? 600 : 0;
    });
    onTestFinished(() => {
      content.mockRestore();
      client.mockRestore();
    });
    const { publish } = mountResult(sentDrain(names(96)));
    publish(Object.fromEntries(names(96).map((h) => [h, DRAINED])));
    const list = screen.getByRole('list', { name: 'Nodes' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(96);
    // All done: no Retry among the rows, so what scrolls takes the keyboard itself.
    expect(within(list).queryByRole('button')).not.toBeInTheDocument();
    expect(list.parentElement?.parentElement).toHaveAttribute('tabindex', '0');
  });

  it('the journal line', () => {
    mountResult();
    expect(screen.getByText(/^Journal:/)).toHaveTextContent(
      `Journal: jdoe drained c[301-304], "${REASON}"`
    );
  });

  it('the status is read once, at the end', () => {
    const { publish } = mountResult();
    // The one live region: the spinners say nothing.
    expect(screen.getByRole('status')).toHaveTextContent('');
    publish({ c301: DRAINED, c302: DRAINED });
    expect(screen.getByRole('status')).toHaveTextContent('');
    publish({ c301: DRAINED, c302: DRAINED, c303: DRAINED, c304: REFUSED });
    expect(screen.getByRole('status')).toHaveTextContent('3 of 4 done');
    expect(screen.getByRole('dialog', { name: 'Drain 4 nodes: 3 of 4 done' })).toBeInTheDocument();
  });

  it("a batch's row says when it goes, and follows the batches as they are sent", () => {
    const { packs, batches, end, play } = mountBatches();
    const [one, two, three] = batches.map((batch) => batch[0]!);
    expect(packs.power).toHaveBeenCalledExactlyOnceWith(batches[0], 'reset', 'jdoe');
    expect(row(one!)).toHaveTextContent(`${one}Not done yet: Batch 1 of 3, at 11:21:00`);
    expect(row(two!)).toHaveTextContent(`${two}Not done yet: Batch 2 of 3, at 11:21:10`);
    expect(row(three!)).toHaveTextContent(`${three}Not done yet: Batch 3 of 3, at 11:21:20`);
    // Only the batch that went runs: the others wait for their time.
    expect(row(one!)).toHaveAttribute('data-status', 'running');
    expect(row(two!)).toHaveAttribute('data-status', 'pending');

    // Batch 2 goes as job j-power-2: its results come from that job.
    end(1);
    play(BATCH_GAP_MS);
    expect(packs.power).toHaveBeenCalledTimes(2);
    end(2);
    expect(row(two!)).toHaveTextContent(`${two}Done: reset`);
    expect(
      screen.getByRole('dialog', { name: 'Power reset 101 nodes: 100 of 101 done' })
    ).toBeInTheDocument();
  });

  it("Start maintenance refused on a node put in maintenance since: a failed row with the pack's detail, and Retry sends it again", () => {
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
    expect(
      screen.getByRole('dialog', { name: 'Start maintenance on 4 nodes: 3 of 4 done' })
    ).toBeInTheDocument();
    expect(row('c303')).toHaveTextContent(`c303Failed: ${TAKEN.detail}Retry`);

    fireEvent.click(within(row('c303')).getByRole('button', { name: 'Retry c303' }));
    expect(packs.maintStart).toHaveBeenCalledTimes(2);
    expect(packs.maintStart).toHaveBeenLastCalledWith(['c303'], REASON, 'jdoe');
    expect(
      screen.getByRole('dialog', { name: 'Start maintenance on c303: 0 of 1 done' })
    ).toBeInTheDocument();
  });

  it('a take-out\'s row is done once maintenance started, and reads "drained, maintenance next" in between', () => {
    const { packs, publish } = mountSent(itemOf('takeOut', FOUR), 'Take out 4 nodes');
    expect(packs.drain).toHaveBeenCalledExactlyOnceWith(FOUR, REASON, 'jdoe');
    const drain = (results: Parameters<typeof jobOf>[2]) => jobOf('j-drain-1', FOUR, results);

    act(() => publish([drain({ c301: DRAINED, c302: REFUSED })]));
    expect(row('c301')).toHaveTextContent(/^c301Not done yet: drained, maintenance next$/);
    expect(row('c302')).toHaveTextContent(`c302Failed: ${REFUSED.detail}`);
    expect(row('c303')).toHaveTextContent(/^c303Not done yet$/);

    // The drain ended: maintenance goes to the three it took, and they wait for it.
    const drained = drain({ c301: DRAINED, c302: REFUSED, c303: DRAINED, c304: DRAINED });
    act(() => publish([drained]));
    expect(packs.maintStart).toHaveBeenCalledExactlyOnceWith(
      ['c301', 'c303', 'c304'],
      REASON,
      'jdoe'
    );
    expect(row('c304')).toHaveTextContent(/^c304Not done yet: drained, maintenance next$/);
    expect(
      screen.getByRole('dialog', { name: 'Take 4 nodes out of production: 0 of 4 done' })
    ).toBeInTheDocument();
    // A node waits for maintenance: no Retry yet, as for any node left to wait for.
    expect(within(row('c302')).queryByRole('button')).not.toBeInTheDocument();

    const STARTED = { ok: true, detail: 'maintenance started' };
    const maintenance = (results: Parameters<typeof jobOf>[2]) =>
      jobOf('j-maint-start-2', ['c301', 'c303', 'c304'], results, {
        pack: 'supervision',
        action: 'maintenance start',
      });
    act(() => publish([drained, maintenance({ c301: STARTED })]));
    expect(row('c301')).toHaveTextContent('c301Done: maintenance started');
    expect(row('c303')).toHaveTextContent(/^c303Not done yet: drained, maintenance next$/);

    act(() => publish([drained, maintenance({ c301: STARTED, c303: STARTED, c304: STARTED })]));
    expect(
      screen.getByRole('dialog', { name: 'Take 4 nodes out of production: 3 of 4 done' })
    ).toBeInTheDocument();
    expect(within(row('c302')).getByRole('button', { name: 'Retry c302' })).toBeInTheDocument();
    expect(screen.getByText(/^Journal:/)).toHaveTextContent(
      `Journal: jdoe took out of production c[301-304], "${REASON}"`
    );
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

    fireEvent.click(within(row('c302')).getByRole('button', { name: 'Retry c302' }));
    expect(packs.drain).toHaveBeenCalledTimes(2);
    expect(packs.drain).toHaveBeenLastCalledWith(['c302'], REASON, 'jdoe');
    // A new take-out, with its own entry and its own result.
    expect(recordAction).toHaveBeenCalledTimes(2);
    expect(recordAction).toHaveBeenLastCalledWith(
      { hosts: ['c302'], action: 'Take out of production', text: REASON },
      'jdoe'
    );
    expect(
      screen.getByRole('dialog', { name: 'Take c302 out of production: 0 of 1 done' })
    ).toBeInTheDocument();

    // Its drain ends: the runner follows it as the first, and maintenance goes to c302.
    const again = jobOf('j-drain-3', ['c302'], { c302: DRAINED });
    act(() => publish([again]));
    expect(packs.maintStart).toHaveBeenCalledTimes(2);
    expect(packs.maintStart).toHaveBeenLastCalledWith(['c302'], REASON, 'jdoe');
    expect(row('c302')).toHaveTextContent(/^c302Not done yet: drained, maintenance next$/);
    act(() => publish([again, maintenance('j-maint-start-4', ['c302'])]));
    expect(
      screen.getByRole('dialog', { name: 'Take c302 out of production: 1 of 1 done' })
    ).toBeInTheDocument();
  });

  it("a take-out's maintenance not sent fails the drained nodes with why", () => {
    const { publish } = mountResult({
      ...sentDrain(),
      key: 'takeOut',
      maintenance: { job: null, refused: NOT_SENT_ROLE },
    });
    publish({ c301: DRAINED, c302: REFUSED, c303: DRAINED, c304: DRAINED });
    expect(row('c301')).toHaveTextContent(`c301Failed: ${NOT_SENT_ROLE}`);
    expect(row('c302')).toHaveTextContent(`c302Failed: ${REFUSED.detail}`);
    expect(screen.getByRole('status')).toHaveTextContent('0 of 4 done');
    expect(screen.getByRole('button', { name: 'Retry the 4 failed' })).toBeInTheDocument();
  });

  it("the caller's note follows the journal line", () => {
    mountResult(sentDrain(), 'c[301-304] are now assigned to you.');
    const note = screen.getByText('c[301-304] are now assigned to you.');
    expect(screen.getByText(/^Journal:/).nextElementSibling).toBe(note);
  });
});
