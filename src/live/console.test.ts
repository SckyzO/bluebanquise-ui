import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Role } from '../app/role';
import type { ConsoleRead } from '../data/model';
import {
  absent,
  down,
  hang,
  HOSTS,
  json,
  liveSite,
  opened,
  routesOf,
  SUMMARIES,
  summaryNow,
  type Answer,
} from './fixtures/site';

const START = Date.parse('2026-12-23T10:00:00Z');
const SECOND = 1_000;
const MINUTE = 60_000;
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const URL = routesOf('c017').console;

beforeEach(() => {
  vi.useFakeTimers({ now: START });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type Part = { offset: number; inode?: number; reset?: boolean; text: string };
const part = ({ offset, inode = 16, reset = false, text }: Part): Answer => {
  return () => json({ offset, inode, reset, text });
};
/** One answer after the other, the last one again and again. */
const inTurn = (...answers: Answer[]): Answer => {
  let next = 0;
  return (query, signal) => answers[Math.min(next++, answers.length - 1)]!(query, signal);
};

/** A page that follows the console of c017, and what it was told. */
async function followed(answer?: Answer, role: Role = 'operator') {
  const site = liveSite();
  site.become({ user: 'jdoe', role });
  const page = opened(answer && { [URL]: answer }, site);
  await pass(SECOND);
  const reads: ConsoleRead[] = [];
  const stop = page.source.tailConsole('c017', (read) => reads.push(read));
  await pass(0);
  const questions = () =>
    page
      .urls()
      .filter((url) => url.startsWith(URL))
      .map((url) => url.slice(URL.length));
  const texts = () => reads.at(-1)!.lines.map(({ text }) => text);
  return { ...page, reads, stop, questions, texts };
}

describe('the console of a host', () => {
  it('is read at once, then every 5 s from the last offset and inode', async () => {
    const { questions, texts, reads } = await followed(
      inTurn(
        part({ offset: 197, reset: true, text: 'one\ntw' }),
        part({ offset: 240, text: 'o\nthree\n' }),
        part({ offset: 240, text: '' })
      )
    );
    expect(texts()).toEqual(['one', 'tw']);
    await pass(5 * SECOND);
    expect(texts()).toEqual(['one', 'two', 'three']);
    await pass(5 * SECOND);
    expect(questions()).toEqual(['', '?offset=197&inode=16', '?offset=240&inode=16']);
    expect(reads.at(-1)!.lines.map(({ id }) => id)).toEqual([0, 1, 2]);
  });

  it('that is silent says when it last answered, with the same lines', async () => {
    const { reads } = await followed(
      inTurn(part({ offset: 4, reset: true, text: 'one\n' }), part({ offset: 4, text: '' }))
    );
    const first = reads.at(-1)!;
    await pass(MINUTE);
    expect(reads.at(-1)).toMatchObject({ asOf: START + SECOND + MINUTE, failure: null });
    expect(reads.at(-1)!.lines).toBe(first.lines);
  });

  it.each([
    ['longer than what the pack gives loses the line it cuts', 70_000, ['two', 'three']],
    ['that the pack gives whole keeps its first line', 60_000, ['one', 'two', 'three']],
  ])('%s', async (_, offset, lines) => {
    const { texts } = await followed(part({ offset, reset: true, text: 'one\ntwo\nthree' }));
    expect(texts()).toEqual(lines);
  });

  it('starts again on a new log, whole however long it is', async () => {
    const { texts, reads } = await followed(
      inTurn(
        part({ offset: 70_000, reset: true, text: 'cut\nold\n' }),
        part({ offset: 80_000, inode: 17, reset: true, text: 'new\nlog\n' }),
        part({ offset: 80_000, inode: 17, text: '' })
      )
    );
    const used = reads.at(-1)!.lines.map(({ id }) => id);
    await pass(5 * SECOND);
    expect(texts()).toEqual(['new', 'log']);
    for (const { id } of reads.at(-1)!.lines) expect(used).not.toContain(id);
  });

  it('with no log says so in the words of the pack, and is asked again', async () => {
    const message =
      'No console log for c017: /var/log/conman/c017.log does not exist (is the host in conman.conf, is conman running?)';
    const site = await followed(() => json({ error: message }, 404));
    expect(site.reads).toMatchObject([
      { lines: [], asOf: null, failure: { kind: 'absent', message } },
    ]);
    site.answers[URL] = part({ offset: 4, reset: true, text: 'one\n' });
    await pass(30 * SECOND);
    expect(site.texts()).toEqual(['one']);
    expect(site.reads.at(-1)!.failure).toBeNull();
  });

  it('keeps its lines when it fails, and goes on from the same offset', async () => {
    const { answers, reads, questions, texts } = await followed(
      part({ offset: 4, reset: true, text: 'one\n' })
    );
    answers[URL] = down;
    await pass(10 * SECOND);
    expect(texts()).toEqual(['one']);
    expect(reads.at(-1)).toMatchObject({ asOf: START + SECOND, failure: { count: 2 } });
    answers[URL] = part({ offset: 8, text: 'two\n' });
    await pass(30 * SECOND);
    expect(texts()).toEqual(['one', 'two']);
    expect(new Set(questions().slice(1))).toEqual(new Set(['?offset=4&inode=16']));
  });

  it.each<[string, Answer, number[]]>([
    ['502', down, [0, 5, 35, 65]],
    ['404', absent, [0, 30, 60]],
  ])(
    'that gives a %s again and again is asked every 30 s, then every 5 s',
    async (_, answer, first) => {
      const site = await followed(answer);
      const from = START + SECOND;
      const times = () =>
        site.requests.filter(({ path }) => path === URL).map(({ at }) => (at - from) / SECOND);
      await pass(10 * MINUTE);
      expect(times().slice(0, first.length)).toEqual(first);
      expect(times()).toHaveLength(21);
      delete site.answers[URL];
      await pass(30 * SECOND);
      const back = times()[21]!;
      await pass(10 * SECOND);
      expect(
        times()
          .filter((time) => time >= back)
          .slice(0, 3)
      ).toEqual([back, back + 5, back + 10]);
    }
  );

  it('refuses an answer it could not go on from', async () => {
    const { reads } = await followed(() => json({ reset: true, text: 'one\n' }));
    expect(reads.at(-1)!.failure?.kind).toBe('unreadable');
  });

  it('never has two questions out', async () => {
    const { asked } = await followed(hang);
    await pass(30 * SECOND);
    expect(asked.filter((path) => path === URL)).toHaveLength(1);
  });
});

describe('the reader of a console', () => {
  it('who has left hears nothing of the answer on its way', async () => {
    let answer = () => {};
    const { reads, stop, asked, leave } = await followed(
      () =>
        new Promise((resolve) => {
          answer = () => resolve(json({ offset: 4, inode: 16, reset: true, text: 'one\n' }));
        })
    );
    stop();
    answer();
    asked.length = 0;
    await pass(MINUTE);
    expect(reads).toEqual([]);
    expect(asked).not.toContain(URL);
    leave();
    await pass(SECOND);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('may leave inside its own call, and leaves no timer behind', async () => {
    const site = liveSite();
    site.become({ user: 'jdoe', role: 'operator' });
    const heard = vi.fn(() => stop());
    // Nobody else listens: the console holds the source by itself.
    const stop = site.source.tailConsole('c017', heard);
    await pass(2 * SECOND);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    await pass(MINUTE);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('gets the next host alone after the first', async () => {
    const { source, reads, stop } = await followed(hang);
    stop();
    const next: ConsoleRead[] = [];
    source.tailConsole('c018', (read) => next.push(read));
    await pass(SECOND);
    expect(next).toHaveLength(1);
    expect(reads).toEqual([]);
  });

  it('asks nothing in a hidden tab, and at once when it shows', async () => {
    const { hide, questions, texts } = await followed(
      inTurn(
        part({ offset: 4, reset: true, text: 'one\n' }),
        part({ offset: 8, text: 'two\n' }),
        part({ offset: 8, text: '' })
      )
    );
    hide(true);
    await pass(10 * MINUTE);
    expect(questions()).toHaveLength(1);
    hide(false);
    await pass(0);
    expect(questions()).toEqual(['', '?offset=4&inode=16']);
    expect(texts()).toEqual(['one', 'two']);
  });

  it('asks at once when the machine wakes', async () => {
    const { questions } = await followed();
    vi.setSystemTime(Date.now() + 10 * MINUTE);
    await pass(SECOND);
    expect(questions()).toHaveLength(2);
  });

  it('asks nothing for a viewer', async () => {
    const { reads, questions } = await followed(undefined, 'viewer');
    await pass(MINUTE);
    expect(questions()).toEqual([]);
    expect(reads).toEqual([]);
  });

  it('who becomes a viewer loses the lines, and an operator starts the log again', async () => {
    const { reads, questions, become } = await followed();
    expect(reads.at(-1)!.lines).toHaveLength(3);
    become({ user: 'akim', role: 'viewer' });
    expect(reads.at(-1)).toEqual({ lines: [], asOf: null, failure: null });
    await pass(MINUTE);
    expect(questions()).toHaveLength(1);
    become({ user: 'jdoe', role: 'operator' });
    await pass(0);
    expect(questions()).toEqual(['', '']);
    expect(reads.at(-1)!.lines).toHaveLength(3);
  });

  it('asks nothing of a site without Operation, until it is installed', async () => {
    const site = liveSite();
    site.become({ user: 'jdoe', role: 'operator' });
    const page = opened({ [SUMMARIES.operation]: absent }, site);
    const heard = vi.fn();
    page.source.tailConsole('c017', heard);
    await pass(MINUTE);
    expect(page.asked).not.toContain(URL);
    page.answers[SUMMARIES.operation] = () => json(summaryNow('operation'));
    await pass(30 * SECOND);
    expect(heard).toHaveBeenCalled();
  });

  it('loses the lines when Operation goes', async () => {
    const { answers, reads, asked } = await followed();
    answers[SUMMARIES.operation] = absent;
    await pass(70 * SECOND);
    expect(reads.at(-1)).toEqual({ lines: [], asOf: null, failure: null });
    asked.length = 0;
    await pass(MINUTE);
    expect(asked).not.toContain(URL);
  });

  it('hears nothing of a host the inventory does not have', async () => {
    const { source, asked } = await followed();
    const heard = vi.fn();
    source.tailConsole('zz9', heard)();
    source.tailConsole('zz9', heard);
    await pass(MINUTE);
    expect(heard).not.toHaveBeenCalled();
    expect(asked).not.toContain(routesOf('zz9').console);
  });

  it('hears nothing of a host that the list, which comes later, does not have', async () => {
    const site = liveSite();
    site.become({ user: 'jdoe', role: 'operator' });
    const page = opened({}, site);
    const list = page.answers[HOSTS]!;
    page.answers[HOSTS] = async (...question) => {
      await new Promise((resolve) => setTimeout(resolve, 12 * SECOND));
      return list(...question);
    };
    const [unknown, known] = [vi.fn(), vi.fn()];
    page.source.tailConsole('zz9', unknown);
    page.source.tailConsole('c017', known);
    await pass(MINUTE);
    expect(unknown).not.toHaveBeenCalled();
    expect(page.asked).not.toContain(routesOf('zz9').console);
    expect(known).toHaveBeenCalled();
  });

  it('hears nothing more of a host that leaves the list, until it is back', async () => {
    const { answers, reads, asked, source } = await followed();
    const list = answers[HOSTS]!;
    answers[HOSTS] = () => json({ hosts: [{ host: 'c018', group: 'fn_compute' }] });
    await pass(10 * MINUTE);
    expect(source.hostDetail('c017')).toBeNull();
    reads.length = asked.length = 0;
    await pass(5 * MINUTE);
    expect(reads).toEqual([]);
    expect(asked).not.toContain(URL);
    answers[HOSTS] = list;
    await pass(5 * MINUTE + SECOND);
    expect(reads.at(-1)!.lines.length).toBeGreaterThan(0);
  });

  it('asks nothing more once the login is refused', async () => {
    const { session, asked } = await followed();
    session.refuse();
    asked.length = 0;
    await pass(MINUTE);
    expect(asked).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
