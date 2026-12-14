import { Badge, Button, Card, HealthDot, Tooltip, type HealthStatus } from '@sckyzo/cosmos-react';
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
import { useNavigate } from 'react-router';
import { useTimeZone } from '../../app/time';
import { alertmanagerUrl, exploreUrl } from '../../app/links';
import { useRole } from '../../app/role';
import { NEEDS_A_LOOK } from '../../app/watchList';
import { ExternalLinkButton } from '../../components/ExternalLinkButton';
import { StateBadge } from '../../components/StateBadge';
import type { Snapshot, SourceId } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { useConfig } from '../../config';
import { statesParam } from '../hosts/hostRows';
import { toLogQL } from '../logql';
import { freshness, freshnessName, freshnessText, type Freshness } from './freshness';

// A pack gives its own refresh period and version; a tool only answers.
const SOURCES: { id: SourceId; label: string; icon: LucideIcon; pack?: true }[] = [
  { id: 'supervision', label: 'Supervision', icon: ShieldCheck, pack: true },
  { id: 'operation', label: 'Operation', icon: Power, pack: true },
  { id: 'slurm', label: 'Slurm', icon: Cpu, pack: true },
  { id: 'alertmanager', label: 'Alertmanager', icon: Bell },
  { id: 'prometheus', label: 'Prometheus', icon: Flame },
  { id: 'loki', label: 'Loki', icon: ScrollText },
];

// The dot says whether the data still comes in, never what the cluster state is.
const DOT: Record<Freshness, HealthStatus> = { ok: 'OK', stale: 'WARN', none: 'UNKNOWN' };

const selectSources = (s: Snapshot) => s.sources;
const selectNow = (s: Snapshot) => s.now;

export function SourceTiles() {
  const sources = useSnapshot(selectSources);
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  const { links } = useConfig();
  const { canAct } = useRole();
  const navigate = useNavigate();
  // Every tile ends on one way further: a page of the UI for the packs, the tool for the others.
  // Slurm is an operator page: a viewer gets no button there, the footer stays empty. The
  // Supervision tile leads to the hosts the watch list holds.
  const pages: Partial<Record<SourceId, { label: string; to: string }>> = {
    supervision: { label: 'Hosts', to: `/hosts?state=${statesParam(NEEDS_A_LOOK)}` },
    operation: { label: 'Hosts', to: '/hosts' },
    slurm: canAct ? { label: 'Slurm', to: '/slurm' } : undefined,
  };
  // The link to the tool, for the sources whose URL config.json holds (the packs have none yet).
  // None to the logs for a viewer: they are operator-level, as the Logs page is.
  const tools: Partial<Record<SourceId, { label: string; url: string }>> = {
    alertmanager: { label: 'Alertmanager', url: alertmanagerUrl(links) },
    prometheus: { label: 'Prometheus', url: links.prometheus },
    loki: canAct ? { label: 'Open in Explore', url: exploreUrl(links, toLogQL({})) } : undefined,
  };
  return (
    <ul aria-label="Data sources" className="grid grid-cols-2 gap-4 lg:grid-cols-3 2xl:grid-cols-6">
      {SOURCES.map(({ id, label, icon: Icon, pack }) => {
        const source = sources[id];
        const fresh = freshness(source, now);
        const text = freshnessText(source, now, timeZone, pack ? label : undefined);
        const tool = tools[id];
        const page = pages[id];
        return (
          <li key={id}>
            <Card padding="sm" className="flex h-full flex-col">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Icon aria-hidden className="size-4 text-(--color-text-secondary)" />
                {label}
                {/* A Tooltip does not make its trigger focusable: the span is the Tab stop. */}
                <Tooltip content={text}>
                  <span tabIndex={0} className="-m-1 inline-flex p-1">
                    <HealthDot status={DOT[fresh]} size="sm" label={freshnessName(fresh, label)} />
                  </span>
                </Tooltip>
                <span className="ms-auto">
                  {/* Data that stopped coming in is not a state of the source: say so. */}
                  {fresh === 'stale' ? (
                    <Badge intent="warning" appearance="outline">
                      Stale
                    </Badge>
                  ) : (
                    <StateBadge state={source.state} />
                  )}
                </span>
              </div>
              <p className="mt-2 line-clamp-2 min-h-[2lh] text-sm" title={source.text}>
                {source.text}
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
