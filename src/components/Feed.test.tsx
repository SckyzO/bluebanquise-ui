import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { happened } from '../data/happened';
import type { ActionJob, ClusterEvent } from '../data/model';
import { expand } from '../data/nodeset';
import { fromSupervisionEvents } from '../data/normalize/supervision';
import { Feed } from './Feed';

const event = (id: number, host: string): ClusterEvent => ({
  id: `e${id}`,
  ts: 100_000 - id,
  host,
  src: 'alertmanager',
  kind: 'Firing',
  text: `NodeDown firing on ${host}`,
  user: 'alertmanager',
});

const NOW = 100_000;
const job = (over: Partial<ActionJob> = {}): ActionJob => ({
  id: 'd405bbf2-6230-45c3-a4ec-4645d2376199',
  pack: 'slurm',
  action: 'drain',
  hosts: ['c211', 'c212'],
  by: 'jdoe',
  reason: 'DIMM B2 swap',
  state: 'success',
  message: '',
  started: 90_000,
  ended: 95_000,
  done: 2,
  results: { c211: { ok: true, detail: '' }, c212: { ok: true, detail: '' } },
  ...over,
});

const onOpen = vi.fn();
function draw(events: ClusterEvent[], jobs: ActionJob[] = []) {
  const rows = happened(events, jobs, { only: 'all', since: null });
  return render(<Feed rows={rows} now={NOW} label="What happened" onOpen={onOpen} />);
}

describe('Feed', () => {
  it("draws Supervision's notes, and an event of a kind it does not know", () => {
    const time = new Date(90_000).toISOString();
    const events = fromSupervisionEvents({
      c001: {
        events: [
          { number: 1, kind: 'Note', time, by: 'jdoe', message: 'fan replaced' },
          { number: 2, kind: 'Reboot', time, by: 'jdoe', message: 'new kernel' },
        ],
      },
    });
    draw(events);
    expect(screen.getAllByText('Note')).toHaveLength(2);
    expect(screen.getByText('fan replaced')).toBeInTheDocument();
    expect(screen.getByText('Reboot: new kernel')).toBeInTheDocument();
  });

  it('names the hosts of a grouped row, in its text too', () => {
    draw([event(1, 'c001'), event(2, 'c002'), event(3, 'c003')]);
    expect(screen.getByRole('link')).toHaveTextContent(/^c\[001-003\]$/);
    expect(screen.getByText(/NodeDown firing on c\[001-003\]/)).toBeInTheDocument();
    expect(screen.queryByText(/<host>/)).toBeNull();
  });

  describe('an action on several hosts', () => {
    const drain = (hosts: string[]): ClusterEvent => ({
      ...{ id: 'a1', ts: 90_000, host: null, src: 'slurm', kind: 'AUDIT', user: 'jdoe' },
      text: 'drain: DIMM',
      audit: { action: 'drain', accepted: true, hosts, message: 'DIMM', jobId: null },
    });
    const row = (hosts: string[]) => {
      draw([drain(hosts)]);
      return within(screen.getByRole('listitem'));
    };

    it('names them, on the list of Hosts, and leaves its text as it is', () => {
      const { getByRole, getByTitle } = row(['c017', 'c018']);
      const link = getByRole('link', { name: 'c[017-018]' });
      expect(link).toHaveAttribute('href', '/hosts?nodes=c%5B017-018%5D');
      expect(getByTitle('DIMM')).toHaveTextContent(/^DIMM$/);
    });

    it('cuts a long set on its line, and counts it', () => {
      const { getByRole } = row(expand('c[001,003,005,007,009,011,013]'));
      expect(getByRole('link')).toHaveAttribute('title', 'c[001,003,005,007,009,011,013]');
      expect(getByRole('link').parentElement).toHaveTextContent(/ \(7\)$/);
    });

    it('links to the only one the site knows', () => {
      const { getByRole } = row(['c017']);
      expect(getByRole('link', { name: 'c017' })).toHaveAttribute('href', '/hosts/c017');
    });

    it('names none when the site knows none', () => {
      const { getByText, queryByRole } = row([]);
      expect(getByText(/Slurm by jdoe$/)).toHaveTextContent('Drain Slurm by jdoe');
      expect(queryByRole('link')).toBeNull();
    });
  });

  // The texts the simulator emits, with the host where it puts it (src/data/feed.ts, src/sim/alerts.ts).
  it.each([
    ['NodeDown: c001 is not answering (node_exporter down)', /c\[001-002\] is not answering/],
    ['BMC of c001 does not answer', /BMC of c\[001-002\] does not answer/],
    ['NodeDown resolved on c001', /NodeDown resolved on c\[001-002\]/],
  ])('keeps a grouped text a sentence: %s', (text, expected) => {
    const two = [event(1, 'c001'), event(2, 'c002')].map((e) => ({
      ...e,
      text: text.replaceAll('c001', e.host!),
    }));
    draw(two);
    expect(screen.getByText(expected)).toBeInTheDocument();
    expect(screen.queryByText(/2 hosts (is|does|resolved)/)).toBeNull();
  });

  it('names the source and the person in the header, and keeps the text line to the text alone', () => {
    const real = {
      ...event(1, 'c001'),
      text: 'NodeDown: c001 is not answering (node_exporter down)',
    };
    draw([{ ...real, src: 'operation', user: 'alice' }]);
    const line = screen.getByTitle(real.text);
    expect(line).toHaveTextContent(/^NodeDown: c001 is not answering \(node_exporter down\)$/);
    expect(screen.getByText(/Operation by alice$/)).toBeInTheDocument();
  });

  it('shows no chain of colons for an automatic source, single or grouped', () => {
    const texts = ['NodeDown: c001 is not answering (node_exporter down)'];
    draw([
      { ...event(1, 'c001'), text: texts[0] },
      { ...event(2, 'c002'), text: texts[0].replaceAll('c001', 'c002') },
      { ...event(3, 'c009'), kind: 'Resolved', text: 'NodeDown resolved on c009' },
    ]);
    expect(
      screen.getByText('NodeDown: c[001-002] is not answering (node_exporter down)')
    ).toBeInTheDocument();
    expect(screen.getAllByText(/Alertmanager$/)).toHaveLength(2);
    expect(screen.queryByText(/Alertmanager:/)).toBeNull();
  });

  it('keeps the host name in the text of a single event', () => {
    draw([event(1, 'c001')]);
    expect(screen.getByText(/NodeDown firing on c001/)).toBeInTheDocument();
  });

  // Cosmos's ActivityFeedItem draws its connector as an aria-hidden span, unless it is the last row.
  it('the last row draws no connector', () => {
    draw([
      event(1, 'c001'),
      { ...event(2, 'c002'), kind: 'Resolved', text: 'NodeDown resolved on c002' },
    ]);
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0].querySelector('span[aria-hidden="true"]')).not.toBeNull();
    expect(rows[rows.length - 1].querySelector('span[aria-hidden="true"]')).toBeNull();
  });

  /** The row, its two lines apart, and whether it is red. */
  const drawn = (events: ClusterEvent[], jobs: ActionJob[] = []) => {
    draw(events, jobs);
    const li = screen.getByRole('listitem');
    const [head, text] = [...li.querySelectorAll('[class*="text-xs"]')]
      .filter((e) => e.closest('time') === null)
      .map((e) => e.textContent);
    return { head, text, red: li.querySelector('[class*="red"]') !== null };
  };

  describe('the job of a pack', () => {
    it('says its action, its nodes, its pack, who asked for it, why, and its result', () => {
      expect(drawn([], [job()])).toEqual({
        head: 'Drain c[211-212] Slurm by jdoe',
        text: 'DIMM B2 swap. Success',
        red: false,
      });
      expect(screen.queryByRole('button')).toBeNull();
    });

    it.each<[string, Partial<ActionJob>, string]>([
      ['with no reason', { reason: '' }, 'Success'],
      ['with a reason that ends its sentence', { reason: 'Why.' }, 'Why. Success'],
      [
        'that runs, as a real pack tells it',
        { state: 'running', reason: '', done: 0, hosts: expand('c[001-017]') },
        'Running on 17 nodes',
      ],
      [
        'that runs on one node',
        { state: 'running', reason: '', done: 0, hosts: ['c001'] },
        'Running',
      ],
      [
        'that runs, with its progress',
        { state: 'running', reason: '', done: 3, hosts: expand('c[001-017]') },
        '3 of 17 done',
      ],
      [
        'that runs on more than a thousand nodes',
        { state: 'running', reason: '', done: 0, hosts: expand('c[0001-1200]') },
        'Running on 1\u00a0200 nodes',
      ],
    ])('%s', (_, over, text) => {
      expect(drawn([], [job(over)])).toMatchObject({ text, red: false });
    });

    const failed = (hosts: string, bad: string, over: Partial<ActionJob> = {}) => {
      const broken = expand(bad);
      return job({
        state: 'failed',
        reason: '',
        hosts: expand(hosts),
        results: Object.fromEntries(
          expand(hosts).map((h) => [h, { ok: !broken.includes(h), detail: '' }])
        ),
        ...over,
      });
    };
    it.each([
      ['some of its nodes', failed('c[001-003]', 'c[001-002]'), '2 of 3 nodes failed'],
      ['all of them', failed('c[001-003]', 'c[001-003]'), 'All 3 nodes failed'],
      ['its only one', failed('c001', 'c001'), 'c001 failed'],
      [
        'a node it says nothing of',
        failed('c[001-003]', 'c001', { results: {} }),
        'No result for the 3 nodes',
      ],
      ['its only one, untold', failed('c001', 'c001', { results: {} }), 'No result for c001'],
    ])('that failed on %s opens its result', (_, one, text) => {
      expect(drawn([], [one])).toMatchObject({ text, red: true });
      const button = screen.getByRole('button', {
        name: `${text}, open the result of Slurm: Drain`,
      });
      fireEvent.click(button);
      expect(onOpen).toHaveBeenLastCalledWith(one, button);
    });
  });

  describe('a line of the audit', () => {
    const ID = 'd405bbf2-6230-45c3-a4ec-4645d2376199';
    const line = (
      src: ClusterEvent['src'],
      action: string,
      message: string,
      over: Partial<NonNullable<ClusterEvent['audit']>> = {}
    ): ClusterEvent => ({
      ...{ id: 'a', ts: 90_000, host: 'c211', src, kind: 'AUDIT', user: 'jdoe' },
      text: `${action}: ${message}`,
      audit: { action, accepted: true, hosts: ['c211'], message, jobId: null, ...over },
    });

    it.each([
      [
        'supervision',
        'maintenance.start',
        'c211 is now in maintenance (DIMM)',
        'Maintenance Start c211 Supervision by jdoe',
        'c211 is now in maintenance (DIMM)',
      ],
      [
        'supervision',
        'probe',
        `Probe requested, job ${ID}`,
        'Probe now c211 Supervision by jdoe',
        'Probe requested',
      ],
      ['operation', 'power.off', `Job ${ID}`, 'Power off c211 Operation by jdoe', undefined],
      ['slurm', 'drain', `Job ${ID}, reason: why`, 'Drain c211 Slurm by jdoe', 'why'],
      ['slurm', 'reboot.now', 'done', 'reboot.now c211 Slurm by jdoe', 'done'],
    ] as const)('of %s, %s reads as that action', (src, action, message, head, text) => {
      const jobId = message.includes(ID) ? ID : null;
      expect(drawn([line(src, action, message, { jobId })])).toEqual({ head, text, red: false });
    });

    it('has the icon of the event it stands for', () => {
      const icon = () => screen.getByRole('listitem').querySelector('svg')!.getAttribute('class');
      const { unmount } = draw([line('supervision', 'maintenance.start', 'fan')]);
      const audit = icon();
      unmount();
      draw([{ ...event(1, 'c211'), src: 'supervision', kind: 'MaintenanceStart' }]);
      expect(icon()).toBe(audit);
    });

    it('is red when the pack refused it, with its message', () => {
      const refused = line('slurm', 'POST /api/drain', 'operator level needed', {
        accepted: false,
        hosts: [],
      });
      expect(drawn([refused])).toEqual({
        head: 'POST /api/drain c211 Slurm by jdoe',
        text: 'Refused: operator level needed',
        red: true,
      });
    });
  });
});
