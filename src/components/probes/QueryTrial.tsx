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
    <p ref={names} tabIndex={-1} className="text-sm text-(--color-text-secondary) outline-none">
      {more > 0 ? 'Among them: ' : 'They are: '}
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

/** The last 7 days: the furthest value of the hosts, with the threshold, then the passes in words. */
function Past({
  q: { side, threshold },
  hosts,
  past,
  end,
}: {
  q: ProbeQuery;
  hosts: string[];
  past: TrialPast;
  end: number;
}) {
  const timeZone = useTimeZone();
  const { points, failed } = past;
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
  const first = points[0]?.[0];
  if (first === undefined) {
    return (
      <p className="text-sm text-(--color-text-secondary)">
        Prometheus has no point of the last 7 days.
      </p>
    );
  }
  // The first point of all the days is one step after their start; a second one may be missing.
  const whole = first <= end - TRIAL_RANGE_MS + 2 * TRIAL_STEP_MS;
  const text = pastText(side, hosts, failed, whole ? null : formatDay(first, timeZone));
  const { data, ...axis } = chart;
  const name = side === 'above' ? 'Highest' : 'Lowest';
  return (
    <>
      {data.length > 0 && (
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
      )}
      <p className="text-sm text-(--color-text-secondary)">{text}</p>
    </>
  );
}

/** Step 3 for a query: what the probe would do now, then what it would have done. */
export function QueryTrial({
  trial: { state, now, past, end },
  q,
  hosts,
  verdict,
}: {
  trial: Trial;
  q: ProbeQuery | null;
  hosts: string[];
  /** What the trial says, null until it is done. */
  verdict: Verdict | null;
}) {
  return (
    <div className="flex flex-col gap-3">
      <StepTitle n={3} title="Try it" note="read from Prometheus, nothing is written" />
      {/* There before the first answer, for a screen reader to hear each one. */}
      <div role="status" className="flex flex-col gap-3 text-sm text-(--color-text-secondary)">
        {state === 'idle' && <p>Fill in the query, its threshold and where it goes to try it.</p>}
        {state === 'asking' && <p>Asking Prometheus…</p>}
        {state === 'refused' && <p>The query was refused: the reason is under it.</p>}
        {state === 'silent' && (
          <AlertBanner intent="warning" role="none">
            BBUI could not try this query: Prometheus does not answer.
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
      {past === 'asking' && (
        <p className="text-sm text-(--color-text-secondary)">Asking for the last 7 days…</p>
      )}
      {past instanceof Error && (
        <ErrorState compact title="Could not read the last 7 days" description={past.message} />
      )}
      {q !== null &&
        end !== null &&
        past !== null &&
        past !== 'asking' &&
        !(past instanceof Error) && <Past q={q} hosts={hosts} past={past} end={end} />}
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
