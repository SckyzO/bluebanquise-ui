import { LineAreaChart } from '@sckyzo/cosmos-charts';
import { AlertBanner, Button, ErrorState } from '@sckyzo/cosmos-react';
import { useMemo, useRef, useState } from 'react';
import { formatDay, useTimeZone } from '../../app/time';
import { countText } from '../../data/clusterSize';
import { fold } from '../../data/nodeset';
import {
  NAMES_SHOWN,
  pastText,
  TRIAL_RANGE_MS,
  TRIAL_STEP_MS,
  valueText,
  type ProbeQuery,
  type TrialPast,
  type Verdict,
} from '../../data/trial';
import { breakable } from '../breakable';
import { axisCategories, timeTicks } from '../timeAxis';
import { StepTitle } from './StepTitle';
import type { Trial } from './useTrial';

/** The hosts that would fail: the first ones, and all of them on demand. */
function Failing({ hosts }: { hosts: string[] }) {
  const [all, setAll] = useState(false);
  const names = useRef<HTMLParagraphElement>(null);
  const more = all ? 0 : hosts.length - NAMES_SHOWN;
  const shown = more > 0 ? hosts.slice(0, NAMES_SHOWN) : hosts;
  return (
    <p
      ref={names}
      // All of them take a screen and more on a large cluster: 12 lines, which the keyboard scrolls.
      {...(all
        ? { role: 'group', 'aria-label': 'Hosts that would fail', tabIndex: 0 }
        : { tabIndex: -1 })}
      className={`text-sm text-(--color-text-secondary) ${all ? 'max-h-60 overflow-y-auto' : 'outline-none'}`}
    >
      {more > 0 ? 'Among them: ' : hosts.length === 1 ? 'It is: ' : 'They are: '}
      <span className="font-mono wrap-anywhere">{breakable(fold(shown))}</span>
      {more > 0 && (
        <>
          {` and ${countText(more)} more. `}
          <Button
            variant="link"
            size="sm"
            onClick={() => {
              setAll(true);
              // The button goes: the focus would go with it.
              names.current?.focus();
            }}
          >
            Show them all
          </Button>
        </>
      )}
    </p>
  );
}

/** The furthest value of the hosts over the last 7 days, with the threshold. */
function PastChart({
  q: { side, threshold },
  points,
}: {
  q: ProbeQuery;
  points: TrialPast['points'];
}) {
  const timeZone = useTimeZone();
  const chart = useMemo(() => {
    // An infinite value has no place on an axis.
    const drawn = points.filter(([, v]) => Number.isFinite(v));
    const times = drawn.map(([t]) => t);
    const categories = axisCategories(times, TRIAL_RANGE_MS, timeZone);
    const at = new Map(times.map((t, i) => [t, categories[i]!]));
    // Every other day, and the end.
    const labels = new Map(
      timeTicks(times, TRIAL_RANGE_MS, timeZone)
        .filter((_, i) => i % 2 === 0)
        .map((t) => [at.get(t)!, formatDay(t, timeZone)])
    );
    if (categories.length > 0) labels.set(categories.at(-1)!, 'now');
    return {
      data: drawn.map(([, v]) => v),
      categories,
      xTicks: [...labels.keys()],
      formatXTick: (category: string | number) => labels.get(String(category)) ?? String(category),
    };
  }, [points, timeZone]);
  const { data, ...axis } = chart;
  const name = side === 'above' ? 'Highest' : 'Lowest';
  if (data.length === 0) return null;
  return (
    <LineAreaChart
      series={[{ name, data }]}
      {...axis}
      variant="line"
      height={160}
      min={Math.min(0, threshold, ...data)}
      formatValue={valueText}
      referenceLines={[
        {
          value: threshold,
          label: `fails ${side} ${threshold}`,
          name: `Fails ${side}`,
          intent: 'danger',
          dashed: true,
        },
      ]}
      referenceLinesInTooltip
      ariaLabel={`${name} value of the hosts, over the last 7 days`}
    />
  );
}

/** The same days in words: how many passes would have failed. */
function pastWords(
  { side }: ProbeQuery,
  hosts: string[],
  { points, failed }: TrialPast,
  end: number,
  timeZone: string | undefined
): string {
  const first = points[0]?.[0];
  if (first === undefined) return 'Prometheus has no point of the last 7 days.';
  // The first point of all the days is one step after their start; a second one may be missing.
  const whole = first <= end - TRIAL_RANGE_MS + 2 * TRIAL_STEP_MS;
  return pastText(side, hosts, failed, whole ? null : formatDay(first, timeZone));
}

/** Step 3 for a query: what the probe would do now, then what it would have done. */
export function QueryTrial({
  trial: { state, now, past, end, message },
  untried,
  q,
  hosts,
  verdict,
}: {
  trial: Trial;
  /** Why nothing is tried, while nothing is. */
  untried: string;
  q: ProbeQuery | null;
  hosts: string[];
  /** What the trial says, null until it is done. */
  verdict: Verdict | null;
}) {
  const timeZone = useTimeZone();
  const read = past === 'asking' || past instanceof Error ? null : past;
  let days: string | null = past === 'asking' ? 'Asking for the last 7 days…' : null;
  if (q !== null && end !== null && read !== null) {
    days = pastWords(q, hosts, read, end, timeZone);
  }
  return (
    <div className="flex flex-col gap-3">
      <StepTitle n={3} title="Try it" note="read from Prometheus, nothing is written" />
      {/* There before the first answer, for a screen reader to hear each one. */}
      <div role="status" className="flex flex-col gap-3 text-sm text-(--color-text-secondary)">
        {state === 'idle' && <p className="wrap-anywhere">{breakable(untried)}</p>}
        {state === 'asking' && <p>Asking Prometheus…</p>}
        {state === 'refused' && <p>The query was refused: the reason is under it.</p>}
        {(state === 'silent' || state === 'failed') && message !== null && (
          <AlertBanner intent="warning" role="none">
            BBUI could not try this query: {message.replace(/\.$/, '')}.
          </AlertBanner>
        )}
        {verdict !== null && (
          <AlertBanner intent={verdict.intent} role="none" bodyAs="div">
            {verdict.lines.map((line) => (
              <p key={line} className="wrap-anywhere">
                {breakable(line)}
              </p>
            ))}
          </AlertBanner>
        )}
      </div>
      {past instanceof Error && (
        <ErrorState compact title="Could not read the last 7 days" description={past.message} />
      )}
      {q !== null && read !== null && <PastChart q={q} points={read.points} />}
      {/* There before its text, as above; out of the column while it has none. */}
      <p
        role="status"
        className={days === null ? 'sr-only' : 'text-sm text-(--color-text-secondary)'}
      >
        {days}
      </p>
      {verdict !== null && verdict.failing.length > 0 && (
        <>
          <Failing hosts={verdict.failing} />
          <AlertBanner intent="info" role="none">
            A probe says that a node must stop taking jobs. To be told and keep the node, write an
            alert rule in Prometheus instead.
          </AlertBanner>
        </>
      )}
      {now !== null && now.label !== null && now.label !== 'host' && (
        <p className="text-sm text-(--color-text-secondary)">
          These series name their host by {now.label}. Supervision has to be set to that label.
        </p>
      )}
    </div>
  );
}
