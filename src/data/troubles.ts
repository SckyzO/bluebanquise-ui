// The words of the banner over every page: which services are not well, and what it costs.
import { durationWords } from './age';
import { joinNames } from './joinNames';
import type { BbuiOutage, Snapshot } from './model';
import { lostOf, outagesOf, type Outage } from './outages';
import { sentence } from './sentence';
import { servicesOf, type Reader, type Service } from './services';

export type TroubleLine = {
  key: string;
  /** Stays the same while it lasts: a screen reader hears it once. */
  what: string;
  /** Right after `what`, up to its full stop: it has the age. */
  age: string;
  /** What it costs; on the line of them all, which others give old data. */
  rest: string;
  /** Whether `rest` names others that are not well, which a screen reader must hear too. */
  isRestSaid?: true;
};

export type Troubles = {
  /** `danger` when one of them is down. */
  intent: 'danger' | 'warning';
  lines: TroubleLine[];
  /** That the other services answer; null when it is not known, or says nothing. */
  others: string | null;
};

/** With more, one line has their names. */
const LINES_MAX = 3;

/** The words for a silence, or for several: with one unreadable, they are true of a silent one too. */
export const silence = (names: string[], unreadable: boolean) =>
  `${joinNames(names)} ${names.length === 1 ? 'has' : 'have'} ${unreadable ? 'given no answer BBUI can read' : 'not answered'}`;

/** For how long the first of them has given nothing. */
function ageOf(since: (number | null)[], now: number): string {
  const known = since.filter((time) => time !== null);
  return known.length === 0 ? '.' : ` for ${durationWords(Math.min(...known), now)}.`;
}

function downLine(outage: Outage, now: number): TroubleLine {
  const { id, name, since, lastAnswer, answered, why, answers, unreadable } = outage;
  const lost = lostOf(id, answered);
  if (!answers) {
    return {
      key: `${id} down`,
      what: silence([name], unreadable),
      age: ageOf([since], now),
      rest: lost,
    };
  }
  // Its question can be long after its last answer: the host list is read every ten minutes.
  const dated =
    answered && lastAnswer !== null ? `No new data for ${durationWords(lastAnswer, now)}. ` : '';
  return { key: `${id} answers`, what: sentence(why), age: '', rest: `${dated}${lost}` };
}

const oldLine = ({ id, name, since, lost }: Service, now: number): TroubleLine => ({
  key: `${id} old`,
  what: `${name} gives old data`,
  age: `, ${durationWords(since ?? now, now)} old.`,
  rest: lost,
});

/** One line for all of them, those that are down first. */
function allInOne(down: Outage[], old: Service[], now: number): TroubleLine {
  const olds = `${joinNames(old.map(({ name }) => name))} ${old.length === 1 ? 'gives' : 'give'} old data`;
  if (down.length === 0) {
    const oldest = Math.min(...old.map(({ since }) => since ?? now));
    return { key: 'all', what: olds, age: `, up to ${durationWords(oldest, now)} old.`, rest: '' };
  }
  const unreadable = down.some((outage) => outage.unreadable || outage.answers);
  return {
    key: 'all',
    what: silence(
      down.map(({ name }) => name),
      unreadable
    ),
    age: ageOf(
      down.map(({ since }) => since),
      now
    ),
    ...(old.length === 0 ? { rest: '' } : { rest: `${olds}.`, isRestSaid: true }),
  };
}

function othersOf(services: Service[]): string | null {
  const well = services.filter(({ state }) => state === 'ok').length;
  const isKnown = services.every(({ state }) => state !== 'waiting');
  // The host list, slurmrestd and the store are not among them.
  if (!isKnown || well === 0 || well === services.length) return null;
  return well === 1 ? 'The other one answers' : `The ${well} others answer`;
}

/** The words for a BBUI that gives nothing itself. */
export const bbuiSilence = ({ onlyErrors }: BbuiOutage) =>
  `BBUI has ${onlyErrors ? 'given only errors' : 'not answered'}`;

/** The one line while it lasts: nothing is known of the services then. */
const bbuiLine = (bbui: BbuiOutage, now: number): TroubleLine => ({
  key: 'bbui',
  what: bbuiSilence(bbui),
  age: ageOf([bbui.since], now),
  rest: 'The page shows what it read before, and nothing can be saved.',
});

/** What is not well; null while everything answers with fresh data, or has not answered yet. */
export function troublesOf(s: Snapshot, reader: Reader): Troubles | null {
  if (s.bbui !== null) {
    return { intent: 'danger', lines: [bbuiLine(s.bbui, s.now)], others: null };
  }
  const services = servicesOf(s, reader);
  const down = outagesOf(s);
  const old = services.filter(({ state }) => state === 'old');
  const count = down.length + old.length;
  if (count === 0) return null;
  return {
    intent: down.length > 0 ? 'danger' : 'warning',
    lines:
      count > LINES_MAX
        ? [allInOne(down, old, s.now)]
        : [
            ...down.map((outage) => downLine(outage, s.now)),
            ...old.map((service) => oldLine(service, s.now)),
          ],
    others: othersOf(services),
  };
}
