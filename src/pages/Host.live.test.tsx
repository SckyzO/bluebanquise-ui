import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OPTIONAL_TOOLS, type OptionalTool } from '../app/mode';
import { openProbePanel } from '../components/probes/fixtures/openPanel';
import { LIVE_DEFAULTS } from '../config';
import type { PackId } from '../data/model';
import error422 from '../live/fixtures/error-422.json';
import gpuInventory from '../live/fixtures/gpu-inventory.json';
import gpuNow from '../live/fixtures/gpu-now.json';
import hostConfig from '../live/fixtures/host-config.json';
import hosts from '../live/fixtures/hosts.json';
import {
  absent,
  ALERTS,
  AUDIT_LINES,
  auditAnswer,
  BATCH_JOBS,
  down,
  hang,
  hostDetail,
  HOSTS,
  json,
  OPERATION_JOBS,
  PROBE_GROUPS,
  QUERY,
  RANGE,
  refuse,
  routesOf,
  SLURM_JOBS,
  SUMMARIES,
  SUPERVISION_HOSTS,
  summaryNow,
  supervisionList,
  type Answer,
} from '../live/fixtures/site';
import { recordOf } from '../live/fixtures/store';
import {
  forbidden,
  openLive,
  OUTAGE,
  OUTAGE_TIMEOUT,
  PACKS_DOWN,
  pass,
  SECOND,
} from './fixtures/livePage';

// jsdom has no scrollIntoView, which Cosmos calls.
const realScrollIntoView = Element.prototype.scrollIntoView;
beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  vi.useFakeTimers({ now: Date.parse('2026-12-23T10:00:00Z') });
});
afterEach(() => {
  Element.prototype.scrollIntoView = realScrollIntoView;
  vi.useRealTimers();
  localStorage.clear();
});

const MINUTE = 60 * SECOND;
const main = () => screen.getByRole('main');
const card = (name: string) => screen.queryByRole('region', { name });
const tile = (name: string) => screen.getByRole('group', { name });
const links = () =>
  within(screen.getByRole('navigation', { name: 'Host sections' })).getAllByRole('link');
const linkNames = () => links().map((l) => l.textContent);
const heading = () => screen.getByRole('heading', { level: 1 });
/** The line under the name: the verdict, and why. */
const verdict = () => {
  const badge = screen.getByText(/^(In production|Out of production.*|State unknown)$/);
  return [badge.textContent, badge.closest('header, div')!.textContent] as const;
};
const said = () => verdict()[0];

/** Each pack that the site does not have. */
const without = (...packs: PackId[]) =>
  Object.fromEntries(packs.map((pack) => [SUMMARIES[pack], absent]));

/** The answers of a site as it is today: no groups in the host list, and no `/config`. */
const today = (host: string): Record<string, Answer> => ({
  [HOSTS]: () => json({ hosts: hosts.hosts.map(({ host: h, group }) => ({ host: h, group })) }),
  [PROBE_GROUPS]: absent,
  [routesOf(host).config]: absent,
});

/** The GPUs of g042, and none for another host. */
const gpusOf: Answer = (query) => {
  const asked = query.get('query')!;
  if (!asked.includes('"')) return json(gpuInventory);
  return json(
    asked.includes('g042') ? gpuNow : { ...gpuNow, data: { ...gpuNow.data, result: [] } }
  );
};

const NEVER = /Never probed|never probed|Every probe passed|All passed/;

describe.each([
  ['with the routes BBUI proposes', true],
  ['as it is today', false],
])('the page of a host on a live site, %s', (_, proposed) => {
  const open = (
    path: string,
    answers: Record<string, Answer> = {},
    config = LIVE_DEFAULTS,
    tools: readonly OptionalTool[] = OPTIONAL_TOOLS
  ) => {
    const host = path.split('/')[0]!;
    return openLive(
      `/hosts/${path}`,
      { [QUERY]: gpusOf, ...(proposed ? {} : today(host)), ...answers },
      'operator',
      config,
      tools
    );
  };

  it('opens with its verdict, its tiles, its sections and its cards', async () => {
    await open('c017');
    expect(heading()).toHaveTextContent('c017');
    expect(said()).toBe('Out of production: 2 to fix');
    expect(main()).toHaveTextContent(/Kernel errors \(dmesg\) failed/);
    expect(tile('Supervision')).toHaveTextContent('Error');
    expect(tile('Slurm')).toHaveTextContent('Drained');
    expect(tile('Power')).toHaveTextContent('On');
    expect(linkNames()).toEqual([
      'Overview',
      expect.stringMatching(/^Probes1\/\d+: 1 of \d+ failed$/),
      'Metrics',
      'Jobs0: 0 running',
      'Journal2: 2 in 24 h',
      'Logs',
      'Console',
      'Inventory',
    ]);
    for (const name of ['Probes', 'Metrics', 'Jobs', 'Logs', 'Journal', 'Identity']) {
      expect(card(name), name).toBeVisible();
    }
  });

  it('says that a drained node still runs jobs, with no count while nothing lists them', async () => {
    const text = 'draining: supervision: ssh_check_dmesg_errors';
    await open('c017', {
      [SUMMARIES.slurm]: () => json(summaryNow('slurm', { c017: { state: 'maintenance', text } })),
    });
    expect(tile('Slurm')).toHaveTextContent('Draining');
    expect(tile('Slurm')).toHaveTextContent('Jobs still run on it');
    expect(main()).toHaveTextContent('; draining, by supervision');
  });

  it('lists the way back, six steps with a record to write', async () => {
    const { router } = await open('c017');
    const back = card('Back to production')!;
    expect(back).toHaveTextContent('2 of 6 done');
    expect(back).toHaveTextContent('Not in maintenance');
    expect(
      within(within(back).getByRole('list', { name: 'Steps' }))
        .getAllByRole('listitem')
        .map((li) => li.querySelector('.sr-only')!.textContent)
    ).toEqual(['Step 2, next: ', 'Step 3, failed: ', 'Step 4, blocked: ', 'Step 6, blocked: ']);
    expect(within(back).queryAllByRole('button')).toEqual([]);
    await act(() => router.navigate('/hosts/c017/logs'));
    const next = document.querySelector<HTMLElement>('[data-next-line]')!;
    expect(next).toHaveTextContent('Step 2: ');
    expect(next).toHaveTextContent('2 of 6 done');
    expect(within(next).queryAllByRole('button')).toEqual([]);
  });

  it('has what the store takes, no other control, and nothing of the demo', async () => {
    await open('c018');
    expect(screen.getByRole('button', { name: /Assign to me/ })).toBeEnabled();
    expect(within(card('Journal')!).getByRole('button', { name: 'Add' })).toBeVisible();
    for (const name of [/Probe now/, /^Power$/]) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    expect(document.body).not.toHaveTextContent(/Demo(?!Host)|in phase 2/);
    expect(screen.queryByText('Open in')).toBeNull();
  });

  it('has "Open in" for the links that are set', async () => {
    const grafana = 'https://grafana.example/d/node';
    await open('c018', {}, { ...LIVE_DEFAULTS, links: { ...LIVE_DEFAULTS.links, grafana } });
    expect(screen.getByText('Open in')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Open in Grafana' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Open in Loki' })).toBeNull();
  });

  describe('its probes', () => {
    it('come from the last pass, and from the groups where the site gives them', async () => {
      await open('c017/probes');
      expect(card('Probes')).toHaveTextContent(/Last pass .*, \d+ checks/);
      expect(card('Where the probes come from') !== null).toBe(proposed);
      expect(card('Probes')!.parentElement!.className.includes('34rem')).toBe(proposed);
    });

    it('say why one failed on its own line, and not what it checks', async () => {
      await open('c017/probes');
      const failed = within(card('Probes')!)
        .getAllByRole('listitem')
        .find((row) => row.textContent.includes('Kernel errors'))!;
      const line = within(failed).getAllByText(/dmesg contains entries at level 'crit'/)[0];
      expect(line).toHaveTextContent(/^CRITICAL: dmesg contains entries at level 'crit'$/);
    });

    it('wait for Supervision, whose summary says what fails', OUTAGE, async () => {
      const { answers } = await open('c017/probes', { [routesOf('c017').detail]: hang });
      expect(card('Probes')).toHaveTextContent('No data yet from Supervision');
      expect(linkNames()[1]).toBe('Probes1: 1 failed');
      expect(tile('Supervision')).toHaveTextContent('ErrorKernel errors (dmesg) failed');
      expect(main()).not.toHaveTextContent(NEVER);
      answers[routesOf('c017').detail] = () => json(hostDetail('c017'));
      await pass(5 * MINUTE);
      expect(card('Probes')).toHaveTextContent('Last pass');
    });

    it('say nothing of a host that is OK before its details come', async () => {
      await open('c018', { [routesOf('c018').detail]: hang });
      expect(said()).toBe('In production');
      expect(tile('Supervision')).toHaveTextContent('OKNo details yet from Supervision');
      expect(card('Probes')).toHaveTextContent('No data yet from Supervision');
      expect(main()).not.toHaveTextContent(NEVER);
    });

    it('are none that Supervision has of a host it does not watch', async () => {
      const gone = {
        [SUMMARIES.supervision]: () => json(summaryNow('supervision', { mg1: null })),
        [routesOf('mg1').detail]: absent,
        [routesOf('mg1').events]: absent,
      };
      const { router } = await open('mg1', gone);
      const NOT_WATCHED = 'Supervision does not watch this host';
      expect(said()).toBe('State unknown');
      expect(tile('Supervision')).toHaveTextContent(`Unknown${NOT_WATCHED}`);
      for (const name of ['Probes', 'Journal']) expect(card(name)).toHaveTextContent(NOT_WATCHED);
      await act(() => router.navigate('/hosts/mg1/probes'));
      expect(card('Probes')).toHaveTextContent(NOT_WATCHED);
      await act(() => router.navigate('/hosts/mg1/inventory'));
      expect(card('Drift')).toHaveTextContent(NOT_WATCHED);
      expect(main()).not.toHaveTextContent(NEVER);
    });

    it.each([
      ['details', 'detail', 'Probes'],
      ['events', 'events', 'Journal'],
    ] as const)(
      'are of a host it watches when the summary lists it and its %s are a 404',
      async (_, route, name) => {
        const { router } = await open('c018', { [routesOf('c018')[route]]: absent });
        // Three 404 in a row, 30 s apart.
        await pass(62 * SECOND);
        expect(card(name)).toHaveTextContent('No data yet from Supervision');
        expect(tile('Supervision')).toHaveTextContent('OK');
        for (const section of ['', '/probes', '/journal', '/inventory']) {
          await act(() => router.navigate(`/hosts/c018${section}`));
          expect(main(), section).not.toHaveTextContent('does not watch');
          expect(main(), section).not.toHaveTextContent(/Nothing happened|has no event/);
        }
      },
      OUTAGE_TIMEOUT
    );

    it('are "Never probed" when Supervision says so', async () => {
      const detail = hostDetail('c018');
      const never = {
        ...detail,
        summary: { ...detail.summary, last_probe: null },
        probes: null,
      };
      await open('c018', {
        [SUMMARIES.supervision]: () =>
          json(summaryNow('supervision', { c018: { state: 'unknown', text: 'never probed' } })),
        [routesOf('c018').detail]: () => json(never),
      });
      expect(tile('Supervision')).toHaveTextContent('UnknownNever probed');
      expect(card('Probes')).toHaveTextContent(
        /Never probedThe loop has not reached this host yet\.$/
      );
    });

    it.each([
      ['refuses them', forbidden, 'Your account cannot read Supervision.', 1],
      ['does not answer', down, 'The tool does not answer', 4],
    ])('give the way back the same reason when Supervision %s', async (_, answer, why, tens) => {
      await open('c017', { [routesOf('c017').detail]: answer });
      for (let i = 0; i < tens; i++) await pass(10 * SECOND);
      const back = card('Back to production')!;
      expect(within(back).getAllByText(why)).toHaveLength(3);
      expect(back).not.toHaveTextContent('No data yet');
    });

    const unknown = () =>
      json(summaryNow('supervision', { c018: { state: 'unknown', text: 'no fresh data' } }));
    it.each([
      ['refuses everything', forbidden, forbidden, 'Your account cannot read Supervision.', 1],
      ['refuses the login', refuse, refuse, 'Supervision refused a login that BBUI accepts', 4],
      ['refuses its details', unknown, forbidden, 'Your account cannot read Supervision.', 1],
      ['gives no detail', unknown, down, 'The tool does not answer', 4],
    ])(
      'give the tile and the verdict the same reason when Supervision %s',
      async (_, summary, detail, why, tens) => {
        await open('c018', {
          [SUMMARIES.supervision]: summary,
          [routesOf('c018').detail]: detail,
        });
        for (let i = 0; i < tens; i++) await pass(10 * SECOND);
        expect(tile('Supervision')).toHaveTextContent(`Unknown${why}`);
        expect(verdict()[0]).toBe('State unknown');
        expect(verdict()[1]).toContain(why);
        expect(card('Probes')).toHaveTextContent(why);
      }
    );

    it(
      'take a refusal from the summary, and drop it once the summary answers',
      OUTAGE,
      async () => {
        const why = 'Your account cannot read Supervision.';
        const { answers } = await open('c018', { [SUMMARIES.supervision]: forbidden });
        await pass(10 * SECOND);
        expect(card('Journal')).toHaveTextContent(why);
        answers[SUMMARIES.supervision] = () => json(summaryNow('supervision'));
        for (let i = 0; i < 8; i++) await pass(10 * SECOND);
        expect(main()).not.toHaveTextContent(why);
        expect(tile('Supervision')).toHaveTextContent('OK');
      }
    );

    it('say why they never came, once the failure counts', async () => {
      await open('c017/probes', { [routesOf('c017').detail]: forbidden });
      expect(card('Probes')).toHaveTextContent('Your account cannot read Supervision.');
    });

    it(
      'keep the panel that adds one, with what was typed, whatever is read again',
      async () => {
        const { answers } = await open('c017/probes');
        const panel = await openProbePanel();
        const args = () => panel.getByRole('textbox', { name: 'Arguments' });
        expect(panel.getByRole('textbox', { name: 'Hosts' })).toHaveValue('c017');
        fireEvent.change(args(), { target: { value: '/ 95' } });
        const { detail } = routesOf('c017');
        const read = hostDetail('c017');
        const summary = { ...read.summary, last_probe: null };
        answers[detail] = () => json({ ...read, summary, probes: null });
        await pass(5 * MINUTE);
        expect(card('Probes')).toHaveTextContent('Never probed');
        expect(args()).toHaveValue('/ 95');
        // The pack loses the host, then has it again.
        answers[detail] = absent;
        await pass(5 * MINUTE);
        expect(card('Probes')).toHaveTextContent('No data yet from Supervision');
        expect(args()).toHaveValue('/ 95');
        answers[detail] = () => json(read);
        await pass(5 * MINUTE);
        expect(card('Probes')).toHaveTextContent('Last pass');
        expect(args()).toHaveValue('/ 95');
      },
      OUTAGE_TIMEOUT
    );

    it('take the panel that adds one away with the host, and open it anew on the next', async () => {
      const { router } = await open('c017/probes');
      const panel = await openProbePanel();
      fireEvent.change(panel.getByRole('textbox', { name: 'Arguments' }), {
        target: { value: '/ 95' },
      });
      await act(() => router.navigate('/hosts/c018/probes'));
      await pass(SECOND);
      expect(heading()).toHaveTextContent('c018');
      expect(screen.queryByRole('dialog')).toBeNull();
      const next = await openProbePanel();
      expect(next.getByRole('textbox', { name: 'Hosts' })).toHaveValue('c018');
      expect(next.getByRole('textbox', { name: 'Arguments' })).toHaveValue('');
    });

    it('stay when a later read fails, and say so', OUTAGE, async () => {
      const { answers } = await open('c017/probes');
      expect(main()).not.toHaveTextContent('Could not refresh');
      answers[routesOf('c017').detail] = down;
      await pass(5 * MINUTE);
      expect(main()).toHaveTextContent('Could not refresh: The tool does not answer');
      expect(card('Probes')).toHaveTextContent('Last pass');
    });
  });

  describe('in a maintenance of which Supervision does not say all', () => {
    const untold = (maintenance: Partial<ReturnType<typeof hostDetail>['maintenance']>) => {
      const detail = hostDetail('c212', 'jdoe');
      const told = { ...detail, maintenance: { ...detail.maintenance, ...maintenance } };
      return { [routesOf('c212').detail]: () => json(told) };
    };

    it.each([
      ['its start', { since: null }, 'by jdoe: why', 'by jdoe; '],
      ['who, why and since when', { since: null, by: null, reason: null }, '', '; '],
    ])('draws every section without %s', async (_, maintenance, tail, why) => {
      const { router } = await open('c212', untold(maintenance));
      await pass(SECOND);
      expect(verdict()[1]).toContain(`in maintenance${tail && ' '}${why}`);
      for (const section of ['', ...linkNames().slice(1)].map((s) => s!.replace(/\d.*/, ''))) {
        const path = section.toLowerCase();
        await act(() => router.navigate(`/hosts/c212/${path}`));
        await pass(100);
        expect(router.state.location.pathname).toMatch(new RegExp(`/${path}$`));
        expect(heading(), section).toHaveTextContent('c212');
        expect(
          within(tile('Supervision')).getByText(`In maintenance${tail && ` ${tail}`}`)
        ).toBeVisible();
        expect(main(), section).not.toHaveTextContent(/NaN|Invalid|since null| by [;:]/);
      }
    });
  });

  describe('while the packs do not answer', () => {
    it('draws the charts, and never says that a probe ran or did not', async () => {
      const { router } = await open('c017', PACKS_DOWN);
      await pass(40 * SECOND);
      expect(said()).toBe('State unknown');
      expect(verdict()[1]).toContain('No data yet from Supervision');
      for (const name of ['Supervision', 'Slurm', 'Power']) {
        expect(tile(name)).toHaveTextContent(/Unknown.*No data yet from/);
      }
      for (const section of ['', '/probes', '/journal', '/inventory', '/console', '/metrics']) {
        await act(() => router.navigate(`/hosts/c017${section}`));
        expect(main(), section).not.toHaveTextContent(NEVER);
        expect(main(), section).not.toHaveTextContent(/Nothing happened|No event yet|not enabled/);
        expect(main(), section).not.toHaveTextContent(/has no event/);
      }
      expect(within(card('Metrics')!).getAllByRole('heading', { level: 3 })).toHaveLength(4);
    });

    it(
      'keeps "State unknown" for a node of a silent Slurm, and not for another host',
      async () => {
        const { answers, router } = await open('c018');
        expect(said()).toBe('In production');
        answers[SUMMARIES.slurm] = down;
        // Over three refresh periods of the pack: its data is old.
        await pass(130 * SECOND);
        expect(said()).toBe('State unknown');
        expect(verdict()[1]).toMatch(/No fresh data from Slurm since/);
        await act(() => router.navigate('/hosts/mg1'));
        await pass(SECOND);
        expect(said()).toBe('In production');
        expect(tile('Slurm')).toHaveTextContent('NoneNot a Slurm node');
      },
      OUTAGE_TIMEOUT
    );

    it('waits for a Slurm that has not read its nodes yet', async () => {
      const started = () => json({ ...summaryNow('slurm'), hosts: {} });
      await open('c018', { [SUMMARIES.slurm]: started });
      expect(said()).toBe('State unknown');
      expect(tile('Slurm')).toHaveTextContent('UnknownNo data yet from Slurm');
    });

    it(
      'keeps its verdict on the return to a tab hidden 5 minutes',
      async () => {
        const { answers, hide } = await open('c018');
        expect(said()).toBe('In production');
        act(() => hide(true));
        // In short steps: act takes the many frames of a chart's animation for a loop of updates.
        for (let i = 0; i < 30; i++) await pass(10 * SECOND);
        for (const url of Object.values(SUMMARIES)) answers[url] = hang;
        act(() => hide(false));
        for (let i = 0; i < 5; i++) {
          expect(said()).toBe('In production');
          await pass(200);
        }
      },
      OUTAGE_TIMEOUT
    );

    it(
      'keeps saying that Operation has not read a power state, on that return',
      async () => {
        const UNREAD = 'Operation has not read its power state yet';
        const unread = summaryNow('operation', {
          c018: { state: 'unknown', text: 'power state not read yet' },
        });
        const { answers, hide } = await open('c018', { [SUMMARIES.operation]: () => json(unread) });
        expect(tile('Power')).toHaveTextContent(UNREAD);
        act(() => hide(true));
        for (let i = 0; i < 30; i++) await pass(10 * SECOND);
        answers[SUMMARIES.operation] = hang;
        act(() => hide(false));
        await pass(200);
        expect(tile('Power')).toHaveTextContent(UNREAD);
      },
      OUTAGE_TIMEOUT
    );
  });

  describe('on a site without a pack', () => {
    const NOT_INSTALLED = 'NoneNot installed on this site';

    it('says "In production" from Supervision alone, without Slurm', async () => {
      const { router } = await open('c018', without('slurm'));
      expect(said()).toBe('In production');
      expect(tile('Slurm')).toHaveTextContent(NOT_INSTALLED);
      expect(card('Jobs')).toBeNull();
      expect(linkNames()).not.toContain('Jobs');
      await act(() => router.navigate('/hosts/c018/jobs'));
      expect(router.state.location.pathname).toBe('/hosts/c018');
    });

    it('says nothing under its name of the jobs of slurmrestd without the Slurm pack', async () => {
      const { asked } = await open('g042', without('slurm'));
      expect(asked).toContain(BATCH_JOBS);
      expect(card('Jobs')).toBeNull();
      expect(verdict()).toEqual(['In production', 'In production']);
    });

    it('asks Slurm alone without Supervision, and speaks of no probe', async () => {
      const idle = summaryNow('slurm', { c018: { state: 'ok', text: 'idle' } });
      const { asked, router } = await open('c018', {
        ...without('supervision'),
        [SUMMARIES.slurm]: () => json(idle),
      });
      expect(said()).toBe('In production');
      expect(tile('Supervision')).toHaveTextContent(NOT_INSTALLED);
      expect(card('Probes')).toBeNull();
      expect(linkNames()[1]).toBe('Metrics');
      expect(card('Journal')).toHaveTextContent('Nothing happened in 24 h');
      fireEvent.click(within(card('Identity')!).getByRole('button', { name: /Toggle/ }));
      expect(card('Identity')).not.toHaveTextContent(/drift/i);
      await act(() => router.navigate('/hosts/c018/inventory'));
      expect(card('Drift')).toBeNull();
      await act(() => router.navigate('/hosts/c018/probes?range=6h'));
      await pass(100);
      expect(router.state.location).toMatchObject({ pathname: '/hosts/c018', search: '?range=6h' });
      expect(heading()).toHaveFocus();
      expect(asked).not.toContain(routesOf('c018').detail);
    });

    it('does not know the state of a host that Slurm does not list, without Supervision', async () => {
      await open('mg1', without('supervision'));
      expect(said()).toBe('State unknown');
      expect(verdict()[1]).toContain('No pack says whether it is in production');
    });

    it('has no power and no console without Operation', async () => {
      const { router } = await open('c018/console', without('operation'));
      expect(router.state.location.pathname).toBe('/hosts/c018');
      expect(tile('Power')).toHaveTextContent(NOT_INSTALLED);
      expect(linkNames()).not.toContain('Console');
    });

    it('still draws the page with none of them', async () => {
      await open('c018', without('supervision', 'operation', 'slurm'));
      expect(said()).toBe('State unknown');
      expect(linkNames()).toEqual(['Overview', 'Metrics', 'Journal', 'Logs', 'Inventory']);
      const { router } = await open('c018/journal', without('supervision', 'operation', 'slurm'));
      expect(router.state.location.pathname).toBe('/hosts/c018/journal');
    });
  });

  describe('its journal', () => {
    it('has the events of the packs, and takes a note and a repair', async () => {
      const { source } = await open('c017/journal');
      const journal = card('Journal')!;
      const lines = () => within(journal).getAllByRole('listitem');
      expect(lines()).toHaveLength(2);
      expect(within(journal).getByText('Error: Failed: ssh_check_dmesg_errors')).toBeVisible();
      expect(screen.getByRole('banner')).toHaveTextContent('c017 · Journal');
      fireEvent.change(within(journal).getByRole('textbox'), {
        target: { value: 'DIMM B2 to swap' },
      });
      fireEvent.click(within(journal).getByRole('button', { name: 'Add' }));
      await pass(SECOND);
      expect(lines()).toHaveLength(3);
      expect(within(journal).getByText(/DIMM B2 to swap/)).toBeVisible();
      const repair = { text: 'DIMM B2 swapped', part: 'DIMM', serial: null, ticket: 'T-42' };
      await act(() => source.store.addLogbookEntry('c017', repair, 'jdoe'));
      expect(journal).toHaveTextContent('DIMM B2 swapped');
      expect(journal).toHaveTextContent('T-42');
      expect(document.body).not.toHaveTextContent(/Demo(?!Host)|in phase 2/);
    });

    it('does not say that it is empty before the store answers', OUTAGE, async () => {
      const { answers } = await open('c018/journal', {
        [recordOf('c018')]: hang,
        [routesOf('c018').events]: () => json({ events: [] }),
      });
      expect(main()).not.toHaveTextContent(/No note/);
      expect(card('Journal')).toHaveTextContent("No answer yet from BBUI's store.");
      delete answers[recordOf('c018')];
      await pass(MINUTE);
      expect(card('Journal')).toHaveTextContent('Nothing in this journal yet.');
    });

    it('does not say "none" before Supervision answers', OUTAGE, async () => {
      const { answers, router } = await open('c018/journal', {
        [routesOf('c018').events]: hang,
      });
      expect(card('Journal')).toHaveTextContent('No data yet from Supervision');
      expect(main()).not.toHaveTextContent(/No note|No event|Nothing/);
      answers[routesOf('c018').events] = () => json({ events: [] });
      await pass(5 * MINUTE);
      expect(card('Journal')).toHaveTextContent('Nothing in this journal yet.');
      await act(() => router.navigate('/hosts/c018'));
      expect(card('Journal')).toHaveTextContent('Nothing happened in 24 h');
    });

    it('has the actions of the other packs on a site without Supervision', async () => {
      const at = Date.now() - MINUTE;
      const drain = { at, pack: 'slurm', action: 'drain', hosts: 'c[017-018]', message: 'DIMM' };
      await open('c018/journal', {
        ...without('supervision'),
        [AUDIT_LINES]: () => json(auditAnswer(drain)),
      });
      expect(card('Journal')).toHaveTextContent(/SLURMAudit line: drain: DIMMjdoe/);
      // The jobs of the packs are read.
      expect(card('Actions')).toBeVisible();
    });

    it("tells once what Supervision's events and its audit both tell", OUTAGE, async () => {
      const at = Date.now() - MINUTE;
      const time = new Date(at).toISOString();
      const own = (number: number, kind: string, message: string) => ({
        ...{ number, kind, message, time },
        by: 'jdoe',
      });
      const line = (action: string, message: string, result: 'ok' | 'failed' = 'ok') => ({
        ...{ at, pack: 'supervision', hosts: 'c017', action, message, result },
      });
      const { answers } = await open('c017/journal', {
        [routesOf('c017').events]: hang,
        [AUDIT_LINES]: () =>
          json(
            auditAnswer(
              line('maintenance.start', 'c017 is now in maintenance (fan)'),
              line('note', 'note added (loud)'),
              line('maintenance.stop', 'refused', 'failed'),
              line('probe', 'Probe requested')
            )
          ),
      });
      const journal = () =>
        within(card('Journal')!)
          .getAllByRole('listitem')
          .map((li) => /SUPERVISION(.*?)jdoe/.exec(li.textContent)![1]);
      const REST = [
        'Audit line: maintenance.stop failed: refused',
        'Audit line: probe: Probe requested',
      ];
      expect(journal().sort()).toEqual([
        'Audit line: maintenance.start: c017 is now in maintenance (fan)',
        REST[0],
        'Audit line: note: note added (loud)',
        REST[1],
      ]);
      answers[routesOf('c017').events] = () =>
        json({ events: [own(1, 'MaintenanceStart', 'fan'), own(2, 'Note', 'loud')] });
      await pass(5 * MINUTE);
      expect(journal().sort()).toEqual([...REST, 'Maintenance Start: fan', 'Note: loud']);
    });

    it(
      "keeps an acknowledge that Supervision's last events are too old to have",
      OUTAGE,
      async () => {
        const { answers } = await open('c018', {
          [routesOf('c018').events]: () => json({ events: [] }),
        });
        expect(card('Journal')).toHaveTextContent('Nothing happened in 24 h');
        answers[routesOf('c018').events] = down;
        const ack = { pack: 'supervision', action: 'acknowledge', hosts: 'c018', message: 'seen' };
        const at = Date.now() + SECOND;
        answers[AUDIT_LINES] = () => json(auditAnswer({ ...ack, at }));
        await pass(MINUTE);
        expect(card('Journal')).toHaveTextContent('Audit line: acknowledge: seen');
        await pass(5 * MINUTE);
        expect(card('Journal')).toHaveTextContent('Audit line: acknowledge: seen');
      }
    );

    it.each([
      ['has not answered', hang, 'No data yet from Supervision'],
      ['refuses', forbidden, 'Your account cannot read Supervision.'],
    ])('says under the lines of the audit that Supervision %s', async (_, events, text) => {
      const at = Date.now() - MINUTE;
      const drain = { at, pack: 'slurm', action: 'drain', hosts: 'c018', message: 'DIMM' };
      const { router } = await open('c018', {
        [routesOf('c018').events]: events,
        [AUDIT_LINES]: () => json(auditAnswer(drain)),
      });
      const says = () => {
        expect(card('Journal')).toHaveTextContent(`drain: DIMMjdoe`);
        expect(card('Journal')!.textContent.endsWith(text)).toBe(true);
      };
      says();
      await act(() => router.navigate('/hosts/c018/journal'));
      says();
      fireEvent.click(within(card('Journal')!).getByText('Notes'));
      expect(card('Journal')).not.toHaveTextContent(text);
    });

    it('says that older actions may be missing when Loki has more than an answer holds', async () => {
      const CUT = 'Only the newest 1000 pack events are read: older ones may be missing.';
      const at = Date.now() - MINUTE;
      const drain = { pack: 'slurm', action: 'drain', hosts: 'c017', message: 'DIMM' };
      const full = Array.from({ length: 1000 }, (_, i) => ({ ...drain, at: at + i }));
      const events = () => json({ events: [] });
      const { router } = await open('c018', {
        [routesOf('c018').events]: events,
        [AUDIT_LINES]: () => json(auditAnswer(...full)),
      });
      const says = () => {
        expect(within(card('Journal')!).getAllByText(CUT)).toHaveLength(1);
        expect(card('Journal')!.textContent.endsWith(CUT)).toBe(true);
        expect(card('Journal')).not.toHaveTextContent(/Nothing (happened|in this journal)/);
      };
      says();
      await act(() => router.navigate('/hosts/c018/journal'));
      says();
      fireEvent.click(within(card('Journal')!).getByText('Events'));
      says();
      fireEvent.click(within(card('Journal')!).getByText('Notes'));
      expect(card('Journal')).toHaveTextContent(/No note yet\.$/);
      await act(() => router.navigate('/hosts/c017'));
      expect(card('Journal')).toHaveTextContent('drain: DIMM');
      says();
    });

    describe('while Loki has given no action of the packs', () => {
      const NONE = /Nothing (happened|in this journal)|No event|No note, logbook/;
      const WAITS = 'No answer yet from Loki.';

      it.each([
        ['c017', {}],
        ['c018', { [routesOf('c018').events]: () => json({ events: [] }) }],
        ['c018', without('supervision')],
      ])(
        'says so of %s, under the lines it has, and never that it has none',
        OUTAGE,
        async (host, given) => {
          const { router, answers } = await open(host, { ...given, [AUDIT_LINES]: hang });
          const says = (text: string) => {
            expect(card('Journal')).toHaveTextContent(
              new RegExp(`${text.replaceAll('.', '\\.')}$`)
            );
            expect(card('Journal')).not.toHaveTextContent(NONE);
          };
          says(WAITS);
          await act(() => router.navigate(`/hosts/${host}/journal`));
          says(WAITS);
          answers[AUDIT_LINES] = down;
          await pass(5 * MINUTE);
          says('The tool does not answer');
          await act(() => router.navigate(`/hosts/${host}`));
          says('The tool does not answer');
        }
      );

      it('says it beside the silence of Supervision', async () => {
        const { router } = await open('c018', {
          [routesOf('c018').events]: hang,
          [AUDIT_LINES]: hang,
        });
        const both = /No data yet from SupervisionNo answer yet from Loki\.$/;
        expect(card('Journal')).toHaveTextContent(both);
        await act(() => router.navigate('/hosts/c018/journal'));
        expect(card('Journal')).toHaveTextContent(both);
      });

      it('says nothing of it under the notes alone', async () => {
        await open('c018/journal', { [AUDIT_LINES]: hang });
        fireEvent.click(within(card('Journal')!).getByText('Notes'));
        expect(card('Journal')).toHaveTextContent(/No note yet\.$/);
      });
    });

    it('speaks of no event on a site with neither Loki nor Supervision', async () => {
      const { router } = await open('c018/journal', without('supervision'), LIVE_DEFAULTS, []);
      expect(card('Journal')).toHaveTextContent(/No note or logbook entry yet\.$/);
      await act(() => router.navigate('/hosts/c018'));
      expect(card('Journal')).toHaveTextContent(/No note or logbook entry in 24 h$/);
    });

    it('keeps the events when a later read fails, and says so', OUTAGE, async () => {
      const { answers } = await open('c017/journal');
      answers[routesOf('c017').events] = down;
      await pass(5 * MINUTE);
      expect(card('Journal')).toHaveTextContent('Could not refresh: The tool does not answer');
      expect(within(card('Journal')!).getAllByRole('listitem')).toHaveLength(2);
    });

    it('goes with the jobs of the packs, as far as their lists go', async () => {
      await open('g042/journal', { [OPERATION_JOBS]: () => json({ jobs: [] }) });
      expect(card('Actions')).toHaveTextContent('None among the last 50 jobs of each pack');
    });

    it.each([
      ['operation', 'Operation'],
      ['slurm', 'Slurm'],
    ] as const)('names %s alone on a site whose other pack lists no job', async (pack, name) => {
      const other = pack === 'operation' ? 'slurm' : 'operation';
      await open('g042/journal', {
        ...without(other),
        [OPERATION_JOBS]: () => json({ jobs: [] }),
        [SLURM_JOBS]: () => json({ jobs: [] }),
      });
      expect(
        within(card('Actions')!).getByText(`None among the last 50 jobs of ${name}`)
      ).toBeVisible();
      expect(card('Actions')).not.toHaveTextContent('each pack');
    });

    it.each([
      ['without a row', 'g042', 'None among the last 50 jobs of each pack'],
      ['above its rows', 'c212', 'Operation: '],
    ])('say that a refused list of jobs is old, %s', OUTAGE, async (_, host, kept) => {
      const { answers } = await open(`${host}/journal`);
      expect(card('Actions')).not.toHaveTextContent('Could not refresh');
      answers[OPERATION_JOBS] = forbidden;
      await pass(5 * MINUTE);
      expect(card('Actions')).toHaveTextContent(
        'Could not refresh: Your account cannot read Operation.'
      );
      expect(card('Actions')).toHaveTextContent(kept);
    });

    it.each([
      ['without a row', 'g042'],
      ['above its rows', 'c212'],
    ])('say it of each list that is refused, %s', OUTAGE, async (_, host) => {
      const { answers } = await open(`${host}/journal`);
      answers[OPERATION_JOBS] = forbidden;
      answers[SLURM_JOBS] = forbidden;
      await pass(5 * MINUTE);
      const said = within(card('Actions')!).getAllByText(/^Could not refresh: /);
      expect(said.map((el) => el.textContent)).toEqual([
        'Could not refresh: Your account cannot read Operation.',
        'Could not refresh: Your account cannot read Slurm.',
      ]);
    });

    it('say that a list of jobs that the pack no longer has is old', OUTAGE, async () => {
      const { answers } = await open('g042/journal');
      answers[SLURM_JOBS] = absent;
      await pass(5 * MINUTE);
      expect(card('Actions')).toHaveTextContent('Could not refresh: ');
    });

    it('leave a silent list of jobs to the banner', OUTAGE, async () => {
      const { answers } = await open('g042/journal');
      answers[OPERATION_JOBS] = down;
      await pass(5 * MINUTE);
      expect(card('Actions')).not.toHaveTextContent('Could not refresh');
      expect(screen.getByRole('alert')).toHaveTextContent('Operation has not answered');
    });

    it('do not say that no job ran while a list has not come', async () => {
      await open('g042/journal', {
        [OPERATION_JOBS]: () => json({ jobs: [] }),
        [SLURM_JOBS]: hang,
      });
      expect(card('Actions')).toHaveTextContent('No answer yet from Slurm.');
      expect(card('Actions')).not.toHaveTextContent('None among');
    });
  });

  describe('its console', () => {
    it('shows the log', async () => {
      await open('c017/console');
      expect(screen.getByRole('log', { name: 'Console of c017' })).toHaveTextContent('c017 login:');
    });

    it('says that it waits while its first answer is slow', async () => {
      await open('c017/console', { [routesOf('c017').console]: hang });
      expect(main()).toHaveTextContent('No data yetNo answer yet from Operation.');
    });

    it('waits for nothing on a site without Operation', async () => {
      await open('c017/console', without('operation'));
      expect(main()).not.toHaveTextContent('No answer yet from Operation');
    });

    it("gives the pack's own sentence for a host with no log", async () => {
      const error = 'No console log for c017.';
      await open('c017/console', { [routesOf('c017').console]: () => json({ error }, 404) });
      expect(main()).toHaveTextContent(`No data yet${error}`);
      expect(screen.queryByRole('log')).toBeNull();
    });

    it.each([
      ['answers a 502', down, 'The tool does not answer'],
      ['hangs', hang, 'Operation took more than 35 seconds.'],
      ['refuses the account', forbidden, 'Your account cannot read Operation.'],
    ])('says why it is not there when Operation %s', OUTAGE, async (_, answer, why) => {
      await open('c017/console', { [SUMMARIES.operation]: answer });
      expect(main()).toHaveTextContent('No data yet');
      await pass(100 * SECOND);
      expect(main()).toHaveTextContent(`No data yet${why}`);
    });

    it('keeps the lines when a later read fails, and says so', OUTAGE, async () => {
      const { answers } = await open('c017/console');
      answers[routesOf('c017').console] = down;
      await pass(MINUTE);
      expect(main()).toHaveTextContent('Could not refresh: The tool does not answer');
      expect(screen.getByRole('log', { name: 'Console of c017' })).toHaveTextContent('c017 login:');
    });
  });

  it('gives the jobs of slurmrestd that run on it', async () => {
    const { router } = await open('g042');
    expect(card('Jobs')).toHaveTextContent('train_llm');
    expect(linkNames()).toContain('Jobs1: 1 running');
    await act(() => router.navigate('/hosts/g042/jobs'));
    expect(card('Jobs')).toHaveTextContent('train_llm');
    await act(() => router.navigate('/hosts/c018/jobs'));
    expect(card('Jobs')).toHaveTextContent('No job runs on c018.');
  });

  it(
    'says that slurmrestd has not answered, then why, and never that no job runs',
    OUTAGE,
    async () => {
      const { answers, router } = await open('c018', { [BATCH_JOBS]: down });
      const expectNoJobs = (why: string) => {
        expect(card('Jobs')).toHaveTextContent(`No data yet${why}`);
        expect(linkNames()).toContain('Jobs');
        expect(main()).not.toHaveTextContent(/No job|0 running/);
      };
      expectNoJobs('No answer yet from slurmrestd.');
      await act(() => router.navigate('/hosts/c018/jobs'));
      expectNoJobs('No answer yet from slurmrestd.');
      await pass(31 * SECOND);
      expectNoJobs('The tool does not answer');
      await act(() => router.navigate('/hosts/c018'));
      expectNoJobs('The tool does not answer');
      answers[BATCH_JOBS] = () => json({ jobs: [] });
      await pass(30 * SECOND);
      expect(card('Jobs')).toHaveTextContent('No job runs on c018.');
      expect(linkNames()).toContain('Jobs0: 0 running');
    }
  );

  it.each([
    ['its jobs', 'g042', 'train_llm'],
    ['that it has none', 'c018', 'No job runs on c018.'],
  ])('keeps %s once slurmrestd refuses them, and says that it is old', async (_, host, kept) => {
    const { answers, router } = await open(host);
    answers[BATCH_JOBS] = forbidden;
    await pass(31 * SECOND);
    const OLD = 'Could not refresh: Your account cannot read slurmrestd.';
    for (const path of [`/hosts/${host}`, `/hosts/${host}/jobs`]) {
      await act(() => router.navigate(path));
      expect(card('Jobs')).toHaveTextContent(OLD);
      expect(card('Jobs')).toHaveTextContent(kept);
    }
  });

  it('leaves to the banner a slurmrestd that goes silent after it answered', OUTAGE, async () => {
    const { answers } = await open('g042');
    answers[BATCH_JOBS] = down;
    await pass(2 * MINUTE);
    expect(screen.getByRole('alert')).toHaveTextContent('slurmrestd has not answered');
    expect(card('Jobs')).toHaveTextContent('train_llm');
    expect(card('Jobs')).not.toHaveTextContent('Could not refresh');
  });

  it('has no logs without Loki, and says that slurmrestd is not configured', async () => {
    const { router } = await open('c018', {}, LIVE_DEFAULTS, []);
    const SAID = 'Not configuredThis card needs slurmrestd, which is not configured on this site.';
    expect(linkNames()).not.toContain('Logs');
    expect(card('Logs')).toBeNull();
    expect(linkNames()).toContain('Jobs');
    expect(card('Jobs')).toHaveTextContent(SAID);
    await act(() => router.navigate('/hosts/c018/jobs'));
    expect(card('Jobs')).toHaveTextContent(SAID);
    await act(() => router.navigate('/hosts/c018/logs'));
    expect(router.state.location.pathname).toBe('/hosts/c018');
  });

  it('gives the addresses under the names of the federator', async () => {
    const { router } = await open('c017');
    fireEvent.click(within(card('Identity')!).getByRole('button', { name: /Toggle/ }));
    const rows = (name: string) =>
      Object.fromEntries(
        within(card(name)!)
          .getAllByRole('term')
          .map((t) => [t.textContent, t.nextElementSibling!.textContent])
      );
    expect(rows('Identity')).toMatchObject({ Address: '10.10.0.17', InfiniBand: '10.20.0.17' });
    expect(rows('Identity')).not.toHaveProperty('BMC');
    await act(() => router.navigate('/hosts/c017/inventory'));
    expect(rows('Inventory')).toMatchObject({ eno1: '10.10.0.17', ib0: '10.20.0.17' });
    for (const row of ['eth0', 'BMC']) expect(rows('Inventory')).not.toHaveProperty(row);
  });

  it('shows the four GPUs of a host that has them, with the threshold only if it is given', async () => {
    const probe = { value: '80', group: 'fn_gpu', overrides: [] };
    const config = { ...hostConfig, host: 'g042', probes: { ssh_check_gpu_nvidia: probe } };
    const given = proposed ? { [routesOf('g042').config]: () => json(config) } : {};
    const { router } = await open('g042', given);
    expect(card('GPUs')).toBeVisible();
    await act(() => router.navigate('/hosts/g042/gpus'));
    await pass(SECOND);
    const gpus = within(card('GPUs')!);
    expect(gpus.getByText(/^4 × NVIDIA H100 80GB HBM3 · /)).toBeVisible();
    for (const i of [0, 1, 2, 3]) expect(gpus.getAllByText(`GPU ${i}`)[0]).toBeVisible();
    expect(gpus.queryByText('warn above 80 °C') !== null).toBe(proposed);
  });

  it(
    'waits for the GPUs that Prometheus could not give, and leaves once it says there are none',
    OUTAGE,
    async () => {
      const { answers, router } = await open('c018/gpus', { [QUERY]: down });
      await pass(20 * SECOND);
      expect(router.state.location.pathname).toBe('/hosts/c018/gpus');
      expect(card('GPUs')).toHaveTextContent('Could not read the GPUsThe tool does not answer');
      answers[QUERY] = gpusOf;
      await pass(MINUTE);
      expect(router.state.location.pathname).toBe('/hosts/c018');
    }
  );

  it(
    'shows the GPUs of a host once Prometheus answers, and keeps them when it stops',
    OUTAGE,
    async () => {
      const { answers, router } = await open('g042/gpus', { [QUERY]: down });
      await pass(20 * SECOND);
      expect(card('GPUs')).toHaveTextContent('Could not read the GPUsThe tool does not answer');
      answers[QUERY] = gpusOf;
      await pass(MINUTE);
      expect(router.state.location.pathname).toBe('/hosts/g042/gpus');
      expect(within(card('GPUs')!).getByRole('table')).toBeVisible();
      answers[QUERY] = down;
      await pass(MINUTE);
      expect(router.state.location.pathname).toBe('/hosts/g042/gpus');
      expect(within(card('GPUs')!).getByRole('table')).toBeVisible();
    }
  );

  it('says why the addresses are not there', async () => {
    await open('c017/inventory', { [routesOf('c017').federator]: forbidden });
    expect(card('Inventory')).toHaveTextContent('AddressesYour account cannot read the host list.');
  });

  it('watches the host for as long as its page is open', OUTAGE, async () => {
    const { asked, router } = await open('c018');
    expect(asked).toContain(routesOf('c018').detail);
    await act(() => router.navigate('/hosts'));
    asked.length = 0;
    await pass(5 * MINUTE);
    expect(asked).not.toContain(routesOf('c018').detail);
  });
});

describe('the page of a host before the host list answers', () => {
  it('has the name, the range and the four charts, whatever the section', OUTAGE, async () => {
    await openLive('/hosts/c017/logs', { [HOSTS]: down });
    await pass(40 * SECOND);
    expect(heading()).toHaveTextContent('c017');
    expect(screen.getByRole('combobox', { name: 'Time range' })).toBeVisible();
    const charts = within(card('Metrics')!);
    expect(charts.getAllByRole('heading', { level: 3 })).toHaveLength(4);
    expect(charts.getAllByText('now')).toHaveLength(4);
    expect(screen.queryByText(/No host named/)).toBeNull();
  });

  it.each<[string, Answer, string]>([
    ['refuses the account', forbidden, 'Your account cannot read the host list.'],
    ['is not there', absent, "The cluster's host list answered HTTP 404."],
    ['does not answer', down, 'The tool does not answer'],
  ])(
    'says why it has only the charts when the list %s',
    async (_, answer, why) => {
      const { answers } = await openLive('/hosts/c017', { [HOSTS]: answer });
      await pass(40 * SECOND);
      expect(within(main()).getByText(why)).toBeVisible();
      expect(card('Metrics')).toBeVisible();
      answers[HOSTS] = () => json(hosts);
      await pass(31 * SECOND);
      expect(within(main()).queryByText(why)).toBeNull();
      expect(tile('Supervision')).toBeVisible();
    },
    OUTAGE_TIMEOUT
  );

  it('says nothing while the list is on its way', async () => {
    await openLive('/hosts/c017', { [HOSTS]: hang });
    await pass(20 * SECOND);
    expect(card('Metrics')).toBeVisible();
    expect(main()).not.toHaveTextContent(/host list|No data yet/);
  });

  it('does not carry the pause of one host to the next', async () => {
    const { router } = await openLive('/hosts/c017', { [HOSTS]: down });
    fireEvent.click(screen.getByRole('button', { name: /Pause/ }));
    expect(screen.getByRole('button', { name: /Resume/ })).toBeVisible();
    await act(() => router.navigate('/hosts/c018'));
    expect(screen.queryByRole('button', { name: /Resume/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Pause/ })).toBeVisible();
  });

  it('says that there is no such host only once the list has come', async () => {
    let release = () => {};
    await openLive('/hosts/zz9', {
      [HOSTS]: () => new Promise((resolve) => (release = () => resolve(json(hosts)))),
    });
    expect(screen.queryByText(/No host named/)).toBeNull();
    expect(heading()).toHaveTextContent('zz9');
    act(release);
    await pass(2 * SECOND);
    expect(screen.getByText('No host named zz9')).toBeVisible();
    expect(heading()).toHaveTextContent('zz9');
    expect(card('Metrics')).toBeNull();
  });
});

describe('a link to the way back, when the host list answers before the packs', () => {
  /** The page with every summary held back, and how to give them. */
  const openBefore = async () => {
    const held: (() => void)[] = [];
    const late = Object.fromEntries(
      Object.entries(SUMMARIES).map(([pack, url]) => [
        url,
        () =>
          new Promise<Response>((resolve) => {
            held.push(() => resolve(json(summaryNow(pack as PackId))));
          }),
      ])
    );
    const page = await openLive('/hosts/c017#back-to-production', late);
    expect(said()).toBe('State unknown');
    const give = async () => {
      act(() => held.forEach((release) => release()));
      await pass(2 * SECOND);
      expect(said()).toMatch(/^Out of production/);
    };
    return { ...page, give };
  };
  const wayBack = () => screen.getByRole('heading', { name: 'Back to production' });

  it("ends on the card's heading", async () => {
    const { give } = await openBefore();
    await give();
    expect(wayBack()).toHaveFocus();
  });

  it('leaves the focus where the reader has put it on the Overview', async () => {
    const { give } = await openBefore();
    const range = screen.getByRole('combobox', { name: 'Time range' });
    act(() => range.focus());
    await give();
    expect(wayBack()).toBeInTheDocument();
    expect(range).toHaveFocus();
  });

  it('is dropped by a reader who went to another section meanwhile', async () => {
    const { give, router } = await openBefore();
    await act(() => router.navigate('/hosts/c017/logs'));
    await act(() => router.navigate('/hosts/c017'));
    await give();
    expect(wayBack()).not.toHaveFocus();
  });
});

describe('the way back of a host whose error the list of Supervision does not give', () => {
  const stepsSaid = () =>
    within(within(card('Back to production')!).getByRole('list', { name: 'Steps' }))
      .getAllByRole('listitem')
      .map((li) => li.querySelector('.sr-only')!.textContent);

  /** c017 as a healthy pass in a maintenance, its error still latched. */
  const inMaintenanceWithPass = (): Record<string, Answer> => {
    const detail = hostDetail('c017', 'jdoe');
    const probes = detail.probes!;
    const passed = Object.fromEntries(
      Object.entries(probes.probes).map(([id, p]) => [id, { ...p, error: false }])
    );
    return {
      [SUMMARIES.supervision]: () =>
        json(summaryNow('supervision', { c017: { state: 'maintenance', text: 'why' } })),
      [routesOf('c017').detail]: () =>
        json({ ...detail, probes: { ...probes, failed: [], probes: passed } }),
    };
  };

  describe.each([
    ['hangs', hang],
    ['is down', down],
  ])('when it %s', (_, answer) => {
    // A list that hangs holds the read of the host back: the pack answers one read at a time.
    it(
      'does not say there is no latched error',
      async () => {
        await openLive('/hosts/c017', { [SUPERVISION_HOSTS]: answer });
        await pass(3 * MINUTE);
        expect(card('Back to production')).not.toHaveTextContent('No latched error');
        expect(stepsSaid()).toContain('Step 4, blocked: ');
      },
      OUTAGE_TIMEOUT
    );

    it(
      'does not send a maintenance to its end over a latched error',
      async () => {
        await openLive('/hosts/c017', {
          ...inMaintenanceWithPass(),
          [SUPERVISION_HOSTS]: answer,
        });
        await pass(3 * MINUTE);
        expect(stepsSaid()).toEqual([
          'Step 2, next: ',
          'Step 4, to do: ',
          'Step 5, blocked: ',
          'Step 6, blocked: ',
        ]);
      },
      OUTAGE_TIMEOUT
    );
  });
});

describe('a latched error, which the list and the host itself both give', () => {
  const inMaintenance = {
    [SUMMARIES.supervision]: () =>
      json(summaryNow('supervision', { c017: { state: 'maintenance', text: 'why' } })),
    [routesOf('c017').detail]: () => json(hostDetail('c017', 'jdoe')),
  };

  it(
    'is over once the list says so, whatever the host said before its route failed',
    async () => {
      const { answers } = await openLive('/hosts/c017', inMaintenance);
      expect(card('Back to production')).not.toHaveTextContent('No latched error');
      expect(said()).toBe('Out of production: 3 to fix');
      answers[routesOf('c017').detail] = down;
      answers[SUPERVISION_HOSTS] = () => json(supervisionList({ c017: { latched: false } }));
      for (let i = 0; i < 18; i++) await pass(10 * SECOND);
      expect(card('Back to production')).toHaveTextContent('No latched error');
      expect(said()).toBe('Out of production: 2 to fix');
      expect(tile('Supervision')).not.toHaveTextContent('Error under maintenance');
    },
    OUTAGE_TIMEOUT
  );

  it(
    'is counted and shown when the host alone gives it, the list being down',
    async () => {
      await openLive('/hosts/c017', { ...inMaintenance, [SUPERVISION_HOSTS]: down });
      for (let i = 0; i < 6; i++) await pass(10 * SECOND);
      expect(card('Back to production')).not.toHaveTextContent('No latched error');
      expect(said()).toBe('Out of production: 3 to fix');
      expect(tile('Supervision')).toHaveTextContent('Error under maintenance');
    },
    OUTAGE_TIMEOUT
  );
});

describe('the charts of a host on a live site', () => {
  it('give the sentence of Prometheus on a question it rejects', async () => {
    await openLive('/hosts/c017/metrics', {
      [RANGE]: () => json(error422, 422),
      [QUERY]: hang,
      [ALERTS]: hang,
    });
    expect(within(card('Metrics')!).getAllByText(error422.error)).toHaveLength(4);
  });

  describe('once the login is refused', () => {
    const SAID = /Could not|BBUI refused|login/;
    const charts = () => within(card('Metrics')!);

    it.each([
      ['a read of Alertmanager', ALERTS],
      ['a chart', RANGE],
    ])('by %s, stay, with the time they stop at', OUTAGE, async (_, url) => {
      const { answers } = await openLive('/hosts/g042/metrics');
      answers[url] = refuse;
      await pass(MINUTE);
      expect(screen.getByRole('alert')).toHaveTextContent(/^Your login is no longer accepted\./);
      expect(card('Metrics')).not.toHaveTextContent(SAID);
      expect(charts().queryAllByText('now')).toHaveLength(0);
      expect(charts().getAllByText(/^min .* avg .* max /)).toHaveLength(4);
    });

    it('by the GPUs, keep the table', OUTAGE, async () => {
      const { answers } = await openLive('/hosts/g042/gpus');
      answers[QUERY] = refuse;
      await pass(MINUTE);
      expect(screen.getByRole('alert')).toHaveTextContent(/^Your login is no longer accepted\./);
      expect(card('GPUs')).not.toHaveTextContent(SAID);
      expect(within(card('GPUs')!).getByRole('table')).toBeVisible();
    });

    it('say nothing when they never had an answer', async () => {
      await openLive('/hosts/c017/metrics', { [RANGE]: refuse });
      await pass(20 * SECOND);
      expect(screen.getByRole('alert')).toHaveTextContent(/^Your login is no longer accepted\./);
      expect(charts().getAllByText('—')).toHaveLength(4);
      expect(card('Metrics')).not.toHaveTextContent(SAID);
      expect(card('Metrics')).not.toHaveTextContent(/min \d/);
    });
  });
});

it('sends no request of the operator level for a viewer', OUTAGE, async () => {
  const { asked } = await openLive('/hosts/c017', {}, 'viewer');
  await pass(MINUTE);
  const routes = Object.values(routesOf('c017'));
  expect(asked.filter((path) => routes.includes(path))).toEqual([]);
  expect(main()).toHaveTextContent('Host pages need the operator level');
});

it('has no console for a viewer to wait for', async () => {
  await openLive('/hosts/c017/console', {}, 'viewer');
  expect(main()).not.toHaveTextContent('No answer yet from Operation');
});
