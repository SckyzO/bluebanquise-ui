import { Badge, Card, RelativeTime } from '@sckyzo/cosmos-react';
import { Bell, Cpu, Flame, Power, ScrollText, ShieldCheck, type LucideIcon } from 'lucide-react';
import { alertmanagerUrl, exploreUrl } from '../../app/links';
import { useRole } from '../../app/role';
import { ExternalLinkButton } from '../../components/ExternalLinkButton';
import { StateBadge } from '../../components/StateBadge';
import type { Snapshot, SourceId } from '../../data/model';
import { isStale } from '../../data/rules';
import { useSnapshot } from '../../data/source';
import { useConfig } from '../../config';
import { toLogQL } from '../logql';

const SOURCES: { id: SourceId; label: string; icon: LucideIcon }[] = [
  { id: 'supervision', label: 'Supervision', icon: ShieldCheck },
  { id: 'operation', label: 'Operation', icon: Power },
  { id: 'slurm', label: 'Slurm', icon: Cpu },
  { id: 'alertmanager', label: 'Alertmanager', icon: Bell },
  { id: 'prometheus', label: 'Prometheus', icon: Flame },
  { id: 'loki', label: 'Loki', icon: ScrollText },
];

const selectSources = (s: Snapshot) => s.sources;
const selectNow = (s: Snapshot) => s.now;

export function SourceTiles() {
  const sources = useSnapshot(selectSources);
  const now = useSnapshot(selectNow);
  const { links } = useConfig();
  const { canAct } = useRole();
  // The link to the tool, for the sources whose URL config.json holds (the packs have none yet).
  // None to the logs for a viewer: they are operator-level, as the Logs page is.
  const tools: Partial<Record<SourceId, { label: string; url: string }>> = {
    alertmanager: { label: 'Alertmanager', url: alertmanagerUrl(links) },
    prometheus: { label: 'Prometheus', url: links.prometheus },
    loki: canAct ? { label: 'Open in Explore', url: exploreUrl(links, toLogQL({})) } : undefined,
  };
  return (
    <ul aria-label="Data sources" className="grid grid-cols-2 gap-4 lg:grid-cols-3 2xl:grid-cols-6">
      {SOURCES.map(({ id, label, icon: Icon }) => {
        const source = sources[id];
        const stale = isStale(source.asOf, source.refresh, now);
        const tool = tools[id];
        return (
          <li key={id}>
            <Card padding="sm" className="h-full">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Icon aria-hidden className="size-4 text-(--color-text-secondary)" />
                {label}
                <span className="ms-auto">
                  {/* Data that stopped coming in is not a state of the source: say so. */}
                  {stale ? (
                    <Badge intent="warning" appearance="outline">
                      Stale
                    </Badge>
                  ) : (
                    <StateBadge state={source.state} />
                  )}
                </span>
              </div>
              <p className="mt-2 text-sm">{source.text}</p>
              <p className="mt-0.5 text-xs text-(--color-text-secondary)">
                data <RelativeTime value={source.asOf} now={now} />
                {source.version !== null && ` · v${source.version}`}
              </p>
              {tool && (
                <div className="-ms-2 mt-2">
                  <ExternalLinkButton label={tool.label} url={tool.url} />
                </div>
              )}
            </Card>
          </li>
        );
      })}
    </ul>
  );
}
