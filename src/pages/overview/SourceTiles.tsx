import { Button, Card, StaleBadge, TooltipHelp } from '@sckyzo/cosmos-react';
import {
  Bell,
  ChevronRight,
  Cpu,
  Flame,
  Power,
  ScrollText,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import { useContext } from 'react';
import { useNavigate } from 'react-router';
import { useTimeZone } from '../../app/time';
import { alertmanagerUrl, exploreUrl } from '../../app/links';
import { useRole } from '../../app/role';
import { MissingContext } from '../../app/site';
import { NEEDS_A_LOOK, statesParam } from '../../app/watchList';
import { STALE_LABELS } from '../../components/staleLabels';
import { ExternalLinkButton } from '../../components/ExternalLinkButton';
import { StateBadge } from '../../components/StateBadge';
import type { Snapshot, SourceId, SourceTile } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { useConfig } from '../../config';
import { toLogQL } from '../logql';
import { freshness, refreshNote } from '../../components/freshness';

// A pack gives its own refresh period and version; a tool only answers.
const SOURCES: { id: SourceId; label: string; icon: LucideIcon; pack?: true }[] = [
  { id: 'supervision', label: 'Supervision', icon: ShieldCheck, pack: true },
  { id: 'operation', label: 'Operation', icon: Power, pack: true },
  { id: 'slurm', label: 'Slurm', icon: Cpu, pack: true },
  { id: 'alertmanager', label: 'Alertmanager', icon: Bell },
  { id: 'prometheus', label: 'Prometheus', icon: Flame },
  { id: 'loki', label: 'Loki', icon: ScrollText },
];

const NOT_CONNECTED = { never: 'Not connected yet' };

/** What a source says, or why it says nothing. One that is down keeps its last text. */
function textOf({ text, failure }: SourceTile, label: string): string {
  if (failure?.kind === 'refused') return `Your account cannot read ${label}.`;
  if (failure?.kind === 'rejected') return failure.message;
  return text;
}

const selectSources = (s: Snapshot) => s.sources;
const selectNow = (s: Snapshot) => s.now;

export function SourceTiles() {
  const sources = useSnapshot(selectSources);
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  const { links } = useConfig();
  const { canRead } = useRole();
  const missing = useContext(MissingContext);
  const navigate = useNavigate();
  // Every tile ends on one way further: a page of the UI for the packs, the tool for the others.
  // Slurm is an operator page: a viewer gets no button there, the footer stays empty. The
  // Supervision tile leads to the hosts the watch list holds.
  const pages: Partial<Record<SourceId, { label: string; to: string }>> = {
    supervision: { label: 'Hosts', to: `/hosts?state=${statesParam(NEEDS_A_LOOK)}` },
    operation: { label: 'Hosts', to: '/hosts' },
    slurm: canRead ? { label: 'Slurm', to: '/slurm' } : undefined,
  };
  // The link to the tool, for the sources whose URL config.json holds (the packs have none yet).
  // None to the logs for a viewer: they are operator-level, as the Logs page is.
  const tools: Partial<Record<SourceId, { label: string; url: string | null }>> = {
    alertmanager: { label: 'Alertmanager', url: alertmanagerUrl(links) },
    prometheus: { label: 'Prometheus', url: links.prometheus },
    loki: canRead ? { label: 'Open in Explore', url: exploreUrl(links, toLogQL({})) } : undefined,
  };
  return (
    <ul
      aria-label="Data sources"
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6"
    >
      {SOURCES.map(({ id, label, icon: Icon, pack }) => {
        const source = sources[id];
        const connected = !missing.includes(id);
        const fresh = connected ? freshness(source, now) : 'none';
        const text = connected ? textOf(source, label) : '';
        const tool = tools[id];
        const page = pages[id];
        const note = pack ? refreshNote(source, label) : null;
        return (
          <li key={id}>
            <Card padding="sm" className="flex h-full flex-col">
              <div data-source-title="" className="flex items-center gap-2 text-sm font-semibold">
                <Icon aria-hidden className="size-4 text-(--color-text-secondary)" />
                {label}
                {note !== null && (
                  <TooltipHelp
                    icon="info"
                    text={note}
                    labels={{ info: `About ${label} refresh` }}
                  />
                )}
                {/* Data that stopped coming in, or never did, is no state of the source: no badge. */}
                {fresh === 'ok' && (
                  <span className="ms-auto">
                    <StateBadge state={source.state} />
                  </span>
                )}
              </div>
              <div className="mt-1">
                <StaleBadge
                  since={!connected || source.asOf === 0 ? null : source.asOf}
                  staleAfter={3 * (source.refresh ?? 0) * 1000}
                  now={now}
                  timeZone={timeZone}
                  tooltip
                  labels={connected ? STALE_LABELS : NOT_CONNECTED}
                />
              </div>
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
