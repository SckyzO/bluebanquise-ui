import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OptionalTool } from '../../app/mode';
import { PreferencesProvider } from '../../app/PreferencesProvider';
import type { Role } from '../../app/role';
import { ToolsContext } from '../../app/site';
import type { ActionJob, ClusterEvent, ReadFailure, ReadState, Snapshot } from '../../data/model';
import { setWindowWidth } from '../../test-window';
import { HOUR, MINUTE, NOW, errorEvent, makeSnapshot } from '../operations/fixtures/ops';
import { fakeSource, nowWrapper } from '../operations/fixtures/source';
import { HappenedCard } from './HappenedCard';
import { useHasHappened } from './useHasHappened';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  localStorage.clear();
  setWindowWidth(2560);
});
afterEach(() => {
  vi.useRealTimers();
});

const job = (over: Partial<ActionJob> = {}): ActionJob => ({
  id: 'j1',
  pack: 'slurm',
  action: 'drain',
  hosts: ['c211'],
  by: 'jdoe',
  reason: '',
  state: 'success',
  message: '',
  started: NOW - HOUR,
  ended: NOW - HOUR,
  done: 1,
  results: { c211: { ok: true, detail: '' } },
  ...over,
});
const failed = job({
  state: 'failed',
  results: { c211: { ok: false, detail: 'c211 is not a node' } },
});
const line = (id: string, ts: number): ClusterEvent => ({
  ...{ id, ts, host: 'c017', src: 'supervision', kind: 'AUDIT', text: id, user: 'jdoe' },
  audit: { action: 'note', accepted: true, hosts: ['c017'], message: id, jobId: null },
});
const error = errorEvent('c017', NOW - MINUTE, ['ping']);

const LOKI: readonly OptionalTool[] = ['loki'];
function draw(
  over: Partial<Snapshot>,
  { tools = LOKI, role = 'operator' }: { tools?: readonly OptionalTool[]; role?: Role } = {}
) {
  const fake = fakeSource(makeSnapshot(over));
  const Now = nowWrapper(fake.source, role);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <Now>
      <PreferencesProvider>
        <ToolsContext value={new Set(tools)}>{children}</ToolsContext>
      </PreferencesProvider>
    </Now>
  );
  return { ...fake, wrapper, ...render(<HappenedCard />, { wrapper }) };
}

const card = () => screen.getByRole('region', { name: 'What happened' });
const rows = () =>
  within(card())
    .queryAllByRole('listitem')
    .map((li) => li.textContent);
const pick = (name: string) => fireEvent.click(within(card()).getByRole('radio', { name }));
const filter = () => within(card()).queryByRole('radiogroup');

const absent: ReadFailure = {
  kind: 'absent',
  message: 'HTTP 404',
  since: NOW,
  count: 2,
  refusedLogin: false,
};
const unread: ReadState = { asOf: null, failure: null };
/** A site without these packs. */
function without(...packs: ('operation' | 'slurm')[]): Partial<Snapshot> {
  const { sources } = makeSnapshot();
  const gone = packs.map((p) => [p, { ...sources[p], asOf: 0, failure: absent }]);
  return { sources: { ...sources, ...Object.fromEntries(gone) } };
}
/** The snapshot's reads, but those that have not answered. */
const waitsFor = (...ids: (keyof Snapshot['reads'])[]): Partial<Snapshot> => ({
  reads: { ...makeSnapshot().reads, ...Object.fromEntries(ids.map((id) => [id, unread])) },
});

describe('HappenedCard', () => {
  it('lists the events and the jobs of the last 24 hours', () => {
    const old = [
      job({ id: 'j2', started: NOW - 25 * HOUR }),
      job({ id: 'j3', pack: 'supervision', action: 'probe' }),
    ];
    draw({ events: [error], actions: [job(), ...old] });
    expect(card()).toHaveTextContent('The last 24 hours');
    expect(rows()).toHaveLength(2);
    expect(rows()[0]).toContain('Error');
    expect(rows()[1]).toContain('Drain');
  });

  it('keeps the filter that was picked', () => {
    const over = { events: [error], actions: [job()] };
    const { unmount } = draw(over);
    pick('Actions');
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toContain('Drain');
    unmount();
    draw(over);
    expect(within(card()).getByRole('radio', { name: 'Actions' })).toBeChecked();
    expect(rows()).toHaveLength(1);
    pick('Everything');
    expect(rows()).toHaveLength(2);
  });

  it('goes back to the oldest pack event that is kept when some are left out', () => {
    const events = [line('new', NOW - HOUR), line('old', NOW - 2 * HOUR)];
    const actions = [job({ started: NOW - 3 * HOUR })];
    draw({ events, actions, auditCut: true });
    expect(card()).toHaveTextContent('The last 2 pack events');
    expect(rows()).toHaveLength(2);
    expect(card()).not.toHaveTextContent('Drain');
  });

  it.each([
    ['Everything', 'Nothing happened in 24 hours'],
    ['Actions', 'No action in 24 hours'],
  ])('says so when it has nothing for %s', (name, text) => {
    draw({});
    pick(name);
    expect(card()).toHaveTextContent(text);
  });

  describe('while a source has not answered', () => {
    it('has the jobs, then says that Loki is missing', () => {
      draw({ ...waitsFor('audit'), actions: [job()] });
      expect(rows()).toHaveLength(1);
      expect(card()).toHaveTextContent(/No answer yet from Loki\.$/);
    });

    it('has the rest, then says that the jobs of Slurm are missing', () => {
      draw({ ...waitsFor('slurmJobs'), events: [error] });
      expect(rows()).toHaveLength(1);
      expect(card()).toHaveTextContent(/No answer yet from Slurm\.$/);
    });

    it('names each, and never says that nothing happened', () => {
      draw(waitsFor('audit', 'operationJobs'));
      expect(card()).toHaveTextContent(
        'No data yetNo answer yet from Loki. No answer yet from Operation.'
      );
      expect(card()).not.toHaveTextContent('Nothing happened');
    });
  });

  describe('on a site without Loki', () => {
    const NO_LOKI = { tools: [] };

    it('has the jobs alone, as far back as the packs keep them, and no filter', () => {
      const actions = [job(), job({ id: 'j2', started: NOW - 96 * HOUR })];
      draw({ ...waitsFor('audit'), events: [error], actions }, NO_LOKI);
      expect(card()).toHaveTextContent(
        'Actions of the Operation and Slurm packs. The events need Loki.'
      );
      expect(rows()).toHaveLength(2);
      expect(filter()).toBeNull();
      expect(card()).not.toHaveTextContent('No answer yet');
    });

    it('names the one pack it has, and says when there is no action', () => {
      draw(without('operation'), NO_LOKI);
      expect(card()).toHaveTextContent('Actions of the Slurm pack. The events need Loki.');
      expect(card()).toHaveTextContent('No action yet');
    });
  });

  it('has every event and no filter on a site with neither Operation nor Slurm', () => {
    localStorage.setItem('bbui.preferences', JSON.stringify({ whatHappened: 'actions' }));
    draw({ ...without('operation', 'slurm'), events: [error] });
    expect(rows()).toHaveLength(1);
    expect(filter()).toBeNull();
  });

  describe('the result of a job that failed', () => {
    const newer = Array.from({ length: 30 }, (_, i) =>
      errorEvent('c017', NOW - (i + 1) * MINUTE, ['ping'])
    ).map((e, i) => ({ ...e, id: `newer ${i}` }));
    const button = () => within(card()).getByRole('button', { name: /^c211 failed/ });
    const dialog = () => screen.getByRole('dialog', { name: 'Drain: c211 failed' });

    it('gives the focus back to its button', async () => {
      draw({ actions: [failed] });
      const opener = button();
      fireEvent.click(opener);
      fireEvent.click(within(dialog()).getAllByRole('button', { name: 'Close' }).at(-1)!);
      await waitFor(() => expect(opener).toHaveFocus());
    });

    it('stays open when newer rows push its own out, then the title has the focus', async () => {
      const { publish } = draw({ actions: [failed] });
      fireEvent.click(button());
      act(() => publish(makeSnapshot({ actions: [failed], events: newer })));
      expect(card()).not.toHaveTextContent('c211');
      expect(dialog()).toHaveTextContent('is not a node');
      fireEvent.click(within(dialog()).getAllByRole('button', { name: 'Close' }).at(-1)!);
      await waitFor(() =>
        expect(screen.getByRole('heading', { name: 'What happened' })).toHaveFocus()
      );
    });
  });

  it.each([
    [2560, 1],
    [1440, 0],
  ])('at %i px, beside the charts or not, has %i region that scrolls', (px, count) => {
    setWindowWidth(px);
    draw({ events: [error] });
    expect(screen.queryAllByRole('region', { name: 'What happened, scrollable' })).toHaveLength(
      count
    );
  });
});

describe('useHasHappened', () => {
  const none = without('operation', 'slurm');
  it.each<[string, Partial<Snapshot>, readonly OptionalTool[], Role, boolean]>([
    ['a site with it all', {}, LOKI, 'operator', true],
    ['no Loki', {}, [], 'operator', true],
    ['no Loki, and Slurm alone', without('operation'), [], 'operator', true],
    ['no Operation, no Slurm', none, LOKI, 'operator', true],
    ['none of the three', none, [], 'operator', false],
    ['a viewer', {}, LOKI, 'viewer', false],
  ])('%s', (_, over, tools, role, has) => {
    const { wrapper, unmount } = draw(over, { tools, role });
    unmount();
    expect(renderHook(useHasHappened, { wrapper }).result.current).toBe(has);
  });
});
