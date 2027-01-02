import { LinkProvider } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useEffect, useRef, useState } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { AppLink } from '../app/AppLink';
import { RoleContext, roleValue, type Role } from '../app/role';
import { CAN_ALL } from '../data/fixtures/can';
import type { ActionJob } from '../data/model';
import { expand, fold } from '../data/nodeset';
import { DataSourceProvider, selectActions, useSnapshot, type Can } from '../data/source';
import { createSimulatorSource } from '../sim';
import { BatchRunner } from './actions/BatchRunner';
import { dialogSource, jobOf } from './actions/fixtures/dialog';
import { useNodeAction } from './actions/useNodeAction';
import { JobResultDialog } from './JobResultDialog';

afterEach(() => {
  Reflect.deleteProperty(navigator, 'clipboard');
});

const refusal = (host: string) => ({
  ok: false,
  detail: `scontrol update NodeName=${host} State=RESUME failed: Invalid node state transition`,
});
const NO_CONTROLLER = { ok: false, detail: 'Unable to contact slurm controller' };
const DONE = { ok: true, detail: 'resumed' };
const ODD = Array.from({ length: 147 }, (_, i) => `c${2 * i + 101}`);

/** A resume of `hosts`: the first ones without a controller, the next ones refused, the rest done. */
const resume = (
  hosts: string[],
  unreached: number,
  refused: number,
  over: Partial<ActionJob> = {}
) =>
  jobOf(
    '60faed71-3b3a',
    hosts,
    Object.fromEntries(
      hosts.map((h, i) => [
        h,
        i < unreached ? NO_CONTROLLER : i < unreached + refused ? refusal(h) : DONE,
      ])
    ),
    { action: 'resume', by: 'sadams', ...over }
  );

const Path = () => {
  const { pathname, search } = useLocation();
  return <p data-testid="path">{pathname + search}</p>;
};

function mount(job: ActionJob, at = '/', role: Role = 'operator', can: Can = CAN_ALL) {
  const onClose = vi.fn();
  const Page = () => {
    const opener = useRef<HTMLButtonElement>(null);
    return (
      <>
        <button ref={opener}>Opener</button>
        <JobResultDialog job={job} returnFocus={opener} onClose={onClose} />
        <Path />
      </>
    );
  };
  const { unmount } = render(
    <DataSourceProvider source={createSimulatorSource()}>
      <RoleContext value={roleValue({ user: 'jdoe', role }, can, null)}>
        <MemoryRouter initialEntries={[at]}>
          <LinkProvider component={AppLink}>
            <BatchRunner>
              <Page />
            </BatchRunner>
          </LinkProvider>
        </MemoryRouter>
      </RoleContext>
    </DataSourceProvider>
  );
  return { onClose, unmount };
}

const dialog = () => screen.getByRole('dialog');
const inDialog = () => within(dialog());
const path = () => screen.getByTestId('path').textContent;
const button = (name: string | RegExp) => inDialog().getByRole('button', { name });
/** The nodes of each box, in order, under its reason. */
const boxes = () =>
  inDialog()
    .getAllByRole('group')
    .map((box) => ({
      reason: document.getElementById(box.getAttribute('aria-labelledby')!)!.textContent,
      nodes: within(box)
        .queryAllByRole('link')
        .map((a) => a.textContent),
    }));

const counts = () => inDialog().queryByRole('list', { name: 'Nodes by state' })?.textContent;

describe('the result of a job', () => {
  it('names every node that failed, under its reason, the most nodes first', () => {
    mount(resume(ODD, 7, 37));
    expect(dialog()).toHaveAccessibleName('Resume: 44 of 147 failed');
    expect(dialog()).toHaveAccessibleDescription(/^Slurm · asked by sadams · .+ ago$/);
    expect(counts()).toBe('Failed 44Done 103');
    expect(boxes()).toEqual([
      {
        reason: 'scontrol update NodeName=node State=RESUME failed: Invalid node state transition',
        nodes: ODD.slice(7, 44),
      },
      { reason: 'Unable to contact slurm controller', nodes: ODD.slice(0, 7) },
    ]);
    expect(button('Close')).toHaveFocus();
  });

  it('says "you" for the reader', () => {
    mount(resume(['c1', 'c2'], 1, 0, { by: 'jdoe' }));
    expect(dialog()).toHaveAccessibleDescription(/asked by you/);
  });

  it('shows the nodes done when asked, and gives them the focus of the button that goes', () => {
    mount(resume(ODD, 7, 37));
    const done = fold(ODD.slice(44));
    expect(dialog()).toHaveTextContent('103 nodes done');
    expect(dialog()).not.toHaveTextContent(done);
    fireEvent.click(button('Show the 103'));
    expect(inDialog().queryByRole('button', { name: /^Show/ })).toBeNull();
    expect(document.activeElement).toHaveTextContent(done);
  });

  it('opens a node, those of a reason, or all that failed, and closes', () => {
    const { onClose } = mount(resume(ODD, 7, 37));
    fireEvent.click(inDialog().getByRole('link', { name: 'c101' }));
    expect(path()).toBe('/hosts/c101');
    fireEvent.click(inDialog().getAllByRole('button', { name: 'Open in Hosts' })[1]!);
    expect(path()).toBe(`/hosts?nodes=${encodeURIComponent(fold(ODD.slice(0, 7)))}`);
    fireEvent.click(button('Open the 44 in Hosts'));
    expect(path()).toBe(`/hosts?nodes=${encodeURIComponent(fold(ODD.slice(0, 44)))}`);
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('stays open for a node opened in another tab', () => {
    const { onClose } = mount(resume(ODD, 7, 37));
    fireEvent.click(inDialog().getByRole('link', { name: 'c101' }), { ctrlKey: true });
    expect(onClose).not.toHaveBeenCalled();
    expect(path()).toBe('/');
  });

  it('with one reason, leaves Hosts to its box', () => {
    mount(resume(ODD, 0, 147));
    expect(dialog()).toHaveAccessibleName('Resume: 147 of 147 failed');
    expect(boxes()).toHaveLength(1);
    expect(inDialog().queryByRole('button', { name: /^Open the/ })).toBeNull();
    expect(dialog()).not.toHaveTextContent('done');
  });

  it('of hundreds of nodes with one reason, gives their set and not a link each, and still copies them', () => {
    const scattered = Array.from({ length: 700 }, (_, i) => `c${2 * i + 1001}`);
    mount(resume(scattered, 0, 700));
    expect(inDialog().queryAllByRole('link')).toEqual([]);
    expect(dialog()).toHaveTextContent('c[1001,1003,1005] and 697 more');
    // The set is too long for an address.
    expect(inDialog().queryByRole('button', { name: 'Open in Hosts' })).toBeNull();
    expect(button('Copy the 700')).toBeInTheDocument();
  });

  it('Retry asks first, on the nodes of the reason, with the reason given', () => {
    mount(resume(ODD, 7, 37, { reason: 'fan swap' }));
    fireEvent.click(button('Retry the 7'));
    // Nothing goes yet: somebody else may have sent it, and hours ago.
    expect(dialog()).toHaveAccessibleName('Resume 7 nodes');
    expect(inDialog().getByRole('textbox', { name: /^Reason/ })).toHaveValue('fan swap');
    expect(inDialog().getByRole('textbox', { name: /^Reason/ })).toHaveFocus();
    expect(button('Resume 7 nodes')).toBeEnabled();
  });

  it('has no Retry that the role could not send', () => {
    const reset = (hosts: string[]) =>
      resume(hosts, 2, 0, { pack: 'operation', action: 'power reset' });
    const { unmount } = mount(reset(['c1', 'c2', 'c3']));
    // An operator resets one node at a time.
    expect(inDialog().queryByRole('button', { name: /^Retry/ })).toBeNull();
    unmount();
    mount(reset(['c1', 'c2', 'c3']), '/', 'admin');
    expect(button('Retry the 2')).toBeInTheDocument();
  });

  it('has no Retry where BBUI does not act on the packs, nor for an action with no dialog', () => {
    const { unmount } = mount(resume(ODD, 7, 0), '/', 'admin', { ...CAN_ALL, actions: false });
    expect(inDialog().queryByRole('button', { name: /^Retry/ })).toBeNull();
    unmount();
    mount(resume(ODD, 7, 0, { pack: 'supervision', action: 'probe' }), '/', 'admin');
    expect(dialog()).toHaveAccessibleName('Probe now: 7 of 147 failed');
    expect(inDialog().queryByRole('button', { name: /^Retry/ })).toBeNull();
    expect(button('Close')).toHaveFocus();
  });

  it('of one node, gives its reason whole and its page', () => {
    mount(resume(['c017'], 0, 1));
    expect(dialog()).toHaveAccessibleName('Resume: c017 failed');
    expect(boxes()).toEqual([{ reason: refusal('c017').detail, nodes: [] }]);
    expect(counts()).toBeUndefined();
    expect(inDialog().queryByRole('button', { name: /^Copy/ })).toBeNull();
    fireEvent.click(button('Open c017'));
    expect(path()).toBe('/hosts/c017');
  });

  it('does not open the page already shown', () => {
    mount(resume(['c017'], 0, 1), '/hosts/c017/journal');
    expect(inDialog().queryByRole('button', { name: 'Open c017' })).toBeNull();
  });

  it('that nothing failed names the nodes at once, with the reason given', () => {
    const hosts = expand('c[101-132]');
    mount(resume(hosts, 0, 0, { reason: 'fan swap' }));
    expect(dialog()).toHaveAccessibleName('Resume: 32 of 32 done');
    expect(dialog()).toHaveTextContent('c[101-132]');
    expect(dialog()).toHaveTextContent('Reason given: "fan swap"');
    expect(inDialog().queryByRole('group')).toBeNull();
    expect(inDialog().queryByRole('button', { name: /^Show/ })).toBeNull();
  });

  it('with no result per node, gives the message of the pack and never says they failed', () => {
    const message = 'bluebanquise-power failed (exit code 2), see the logs of the job';
    const hosts = ODD.slice(0, 60);
    mount(
      jobOf('b2', hosts, {}, { pack: 'operation', action: 'power reset', state: 'failed', message })
    );
    expect(dialog()).toHaveAccessibleName('Power reset: no result for the 60 nodes');
    expect(dialog()).toHaveTextContent('The Operation pack gave no result');
    expect(dialog()).toHaveTextContent(message);
    expect(boxes()).toEqual([
      {
        reason: 'Some of these nodes may have been done. Their state now is on their page.',
        nodes: hosts,
      },
    ]);
    expect(counts()).toBe('No result 60');
    expect(dialog()).not.toHaveTextContent(/nodes failed|nodes done/);
    expect(inDialog().queryByRole('button', { name: /^Retry/ })).toBeNull();
  });

  it('with no result for its one node, says so of that node', () => {
    mount(jobOf('b2', ['c017'], {}, { state: 'failed', message: 'Unknown action x' }));
    expect(dialog()).toHaveAccessibleName('Drain: no result for c017');
    expect(boxes()[0]!.reason).toBe('This node may have been done. Its state now is on its page.');
    expect(button('Open c017')).toBeInTheDocument();
  });

  it('copies the nodes of a reason, and says when the browser refuses', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    mount(resume(ODD, 7, 37));
    await act(async () => void fireEvent.click(button('Copy the 7')));
    expect(writeText).toHaveBeenCalledWith(fold(ODD.slice(0, 7)));
    expect(inDialog().getByText('Copied', { selector: '[role=status] *' })).toBeInTheDocument();
    Reflect.deleteProperty(navigator, 'clipboard');
    await act(async () => void fireEvent.click(button('Copy the 37')));
    expect(inDialog().getByText(/^The browser refused the copy\./)).toHaveAttribute(
      'role',
      'alert'
    );
  });
});

describe('the result of a job that this tab started', () => {
  const HOSTS = expand('c[001-101]');
  const RESET = { pack: 'operation', action: 'power reset' } as const;
  const done = (hosts: string[]) =>
    Object.fromEntries(hosts.map((h) => [h, { ok: true, detail: 'reset' }]));

  it('opens its whole action, with the batches that the packs list no longer', () => {
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    const { packs, publish, wrap } = dialogSource();
    let send: ReturnType<typeof useNodeAction> | undefined;
    const Page = () => {
      const sendNow = useNodeAction();
      useEffect(() => void (send = sendNow), [sendNow]);
      const [shown, setShown] = useState<ActionJob | null>(null);
      const last = useSnapshot(selectActions)[0]!;
      return (
        <>
          <button onClick={() => setShown(last)}>Open</button>
          {shown !== null && <JobResultDialog job={shown} onClose={() => {}} />}
        </>
      );
    };
    render(wrap(<Page />, 'admin'));
    act(() => void send!('powerReset', HOSTS, 'new BIOS settings'));
    const batch = (n: number) => vi.mocked(packs.power).mock.calls[n - 1]![0];
    for (const n of [1, 2, 3]) {
      // The list holds the last job alone.
      act(() => publish([jobOf(`j-power-${n}`, batch(n), done(batch(n)), RESET)]));
      act(() => void vi.advanceTimersByTime(10_000));
    }
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(dialog()).toHaveAccessibleName('Power reset: 101 of 101 done');
    expect(dialog()).toHaveAccessibleDescription(/ · 3 batches of 50$/);
    // The pack keeps no reason for a power change; this tab does.
    expect(dialog()).toHaveTextContent('Reason given: "new BIOS settings"');
  });
});
