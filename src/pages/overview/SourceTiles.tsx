import { Badge, Button, Card, StaleBadge, TooltipHelp } from '@sckyzo/cosmos-react';
import {
  Bell,
  ChevronRight,
  Cpu,
  Flame,
  Power,
  ScrollText,
  ShieldCheck,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import { useNavigate } from 'react-router';
import { useTimeZone } from '../../app/time';
import { alertmanagerUrl, exploreUrl } from '../../app/links';
import { usePageAccess } from '../../app/pages';
import { useRole } from '../../app/role';
import { usePartState, type PartState } from '../../app/site';
import { NEEDS_A_LOOK, statesParam } from '../../app/watchList';
import { STALE_LABELS } from '../../components/staleLabels';
import { ExternalLinkButton } from '../../components/ExternalLinkButton';
import { StateBadge } from '../../components/StateBadge';
import { durationWords } from '../../data/age';
import type { ReadFailure, ReadState, Snapshot, SourceId, SourceTile } from '../../data/model';
import { refusalText } from '../../data/noData';
import { holds } from '../../data/normalize/parts';
import { isInstalled } from '../../data/packs';
import { useSnapshot } from '../../data/source';
import { SOURCE_NAMES } from '../../data/sourceNames';
import { useConfig } from '../../config';
import { auditQuery } from '../../data/logql';
import { freshness, refreshNote } from '../../components/freshness';

// A pack gives its own refresh period and version; a tool only answers.
const LOOKS: Record<SourceId, { icon: LucideIcon; pack?: true }> = {
  supervision: { icon: ShieldCheck, pack: true },
  operation: { icon: Power, pack: true },
  slurm: { icon: Cpu, pack: true },
  alertmanager: { icon: Bell },
  prometheus: { icon: Flame },
  loki: { icon: ScrollText },
};

/**
 * What a source says, or why it says nothing. One that no longer gives it keeps its last text, with
 * its age. `counted` is the read the text comes from: the tile of a tool with two reads holds the
 * failure and the age of the worse one, which may be the other.
 */
function textOf(tile: SourceTile, counted: ReadState, label: string, now: number): string {
  const { text } = tile;
  const { asOf, failure } = counted;
  const refusal = refusalText(failure, label) ?? refusalText(tile.failure, label);
  if (refusal !== null) return refusal;
  if (!holds(failure)) return text;
  if (asOf === null || text === '') {
    // Its badge says "No data yet", unless its other read has answered.
    return failure.kind === 'down' && tile.asOf === 0 ? '' : failure.message;
  }
  const last = `${text}, ${durationWords(asOf, now)} ago`;
  // The tile cuts its text after two lines: a long sentence comes last.
  return failure.kind === 'down' ? `Does not answer. ${last}` : `${last}. ${failure.message}`;
}

/** The failure that `textOf` tells of: a refusal first, then that of the read the text comes from. */
function failureOf(tile: SourceTile, counted: ReadState): ReadFailure | null {
  const failures = [counted.failure, tile.failure].filter(holds);
  const refusal = failures.find((f) => f.kind === 'refused' || f.kind === 'rejected');
  return refusal ?? failures[0] ?? null;
}

const NO_LOKI: Partial<Record<PartState, string>> = {
  unset: 'Not configured',
  missing: 'Not connected yet',
};

const selectSources = (s: Snapshot) => s.sources;
const selectAlertsRead = (s: Snapshot) => s.reads.alerts;
const selectNow = (s: Snapshot) => s.now;

export function SourceTiles() {
  const sources = useSnapshot(selectSources);
  const alertsRead = useSnapshot(selectAlertsRead);
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  const { links, logs } = useConfig();
  const { canRead } = useRole();
  const access = usePageAccess();
  const loki = usePartState('loki');
  // Why the tile of Loki has nothing of it to show: a viewer never reads it, on any site.
  const noLoki = NO_LOKI[loki] ?? (canRead ? null : 'For operators only');
  const navigate = useNavigate();
  // Every tile ends on one way further: a page of the UI for the packs, the tool for the others.
  // Slurm is an operator page: a viewer gets no button there, the footer stays empty. The
  // Supervision tile leads to the hosts the watch list holds.
  const pages: Partial<Record<SourceId, { label: string; to: string }>> = {
    supervision: { label: 'Hosts', to: `/hosts?state=${statesParam(NEEDS_A_LOOK)}` },
    operation: { label: 'Hosts', to: '/hosts' },
    slurm: access('/slurm') === 'open' ? { label: 'Slurm', to: '/slurm' } : undefined,
  };
  // The link to the tool, for the sources whose URL config.json holds (the packs have none yet).
  // None to the logs for a viewer: they are operator-level, as the Logs page is.
  const tools: Partial<Record<SourceId, { label: string; url: string | null }>> = {
    alertmanager: { label: 'Alertmanager', url: alertmanagerUrl(links) },
    prometheus: { label: 'Prometheus', url: links.prometheus },
    // What the tile counts, over the same day.
    loki: canRead
      ? { label: 'Open in Loki', url: exploreUrl(links, logs, [auditQuery(logs)], '24h') }
      : undefined,
  };
  return (
    <ul
      aria-label="Data sources"
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6"
    >
      {SOURCE_NAMES.map(({ id, name: label }) => {
        const { icon: Icon, pack } = LOOKS[id];
        const source = sources[id];
        const unread = id === 'loki' ? noLoki : null;
        const connected = unread === null;
        // A pack that is not there has no state, no age and nothing to lead to.
        const installed = !pack || isInstalled(source);
        const fresh = connected ? freshness(source, now) : 'none';
        // The text of Alertmanager counts its alerts, not its silences.
        const counted = id === 'alertmanager' ? alertsRead : source;
        const failure = connected && installed ? failureOf(source, counted) : null;
        const text = !installed
          ? 'Not installed on this site'
          : connected
            ? textOf(source, counted, label, now)
            : '';
        const tool = tools[id];
        const page = installed ? pages[id] : undefined;
        const note = pack ? refreshNote(source, label) : null;
        return (
          <li key={id}>
            <Card padding="sm" className="flex h-full flex-col">
              {/* "No answer" is longer than "OK": in a narrow tile it goes under the name, whole. */}
              <div
                data-source-title=""
                className={`flex items-center gap-2 text-sm font-semibold ${failure !== null ? 'flex-wrap' : ''}`}
              >
                <Icon aria-hidden className="size-4 text-(--color-text-secondary)" />
                {label}
                {note !== null && (
                  <TooltipHelp
                    icon="info"
                    text={note}
                    labels={{ info: `About ${label} refresh` }}
                  />
                )}
                {/* Data that stopped coming in, or never did, is no state of the source: no badge,
                    unless its reads fail. */}
                {(failure !== null || fresh === 'ok') && (
                  <span className="ms-auto">
                    {failure !== null ? (
                      <Badge intent="warning" icon={TriangleAlert}>
                        {failure.kind === 'down' ? 'No answer' : 'Error'}
                      </Badge>
                    ) : (
                      <StateBadge state={source.state} />
                    )}
                  </span>
                )}
              </div>
              {installed && (
                <div className="mt-1">
                  <StaleBadge
                    since={!connected || source.asOf === 0 ? null : source.asOf}
                    staleAfter={3 * (source.refresh ?? 0) * 1000}
                    now={now}
                    timeZone={timeZone}
                    tooltip
                    labels={unread === null ? STALE_LABELS : { never: unread }}
                  />
                </div>
              )}
              <p className="mt-2 line-clamp-2 min-h-[2lh] text-sm" title={text}>
                {text}
              </p>
              {/* The footer keeps the height of a small button even when empty, so the row stays
                  aligned: `box-content` puts the padding on top of Cosmos's control height. */}
              <div className="min-h-ctrl-32 -ms-2 mt-auto box-content pt-2">
                {tool && <ExternalLinkButton label={tool.label} url={tool.url} />}
                {page && (
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={ChevronRight}
                    iconPosition="end"
                    onClick={() => void navigate(page.to)}
                  >
                    {page.label}
                  </Button>
                )}
              </div>
            </Card>
          </li>
        );
      })}
    </ul>
  );
}
