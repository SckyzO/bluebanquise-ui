import { Button, toast, Tooltip } from '@sckyzo/cosmos-react';
import { ExternalLink } from 'lucide-react';
import { alertmanagerUrl, exploreUrl, grafanaUrl, prometheusUrl } from '../../app/links';
import { useConfig } from '../../config';
import { toLogQL } from '../logql';
import { SideCard } from './SideCard';

/**
 * A tool's button, outlined with its icon first, as the mockup draws them. It does what
 * `ExternalLinkButton` does, which draws a ghost button with its icon at the end: the POC opens
 * nothing, it shows where the tool would open.
 */
function OpenButton({
  label,
  url,
  'aria-describedby': describedBy,
}: {
  label: string;
  url: string;
  /** What describes the button: a `Tooltip` around it sets this one. */
  'aria-describedby'?: string;
}) {
  return (
    <Button
      variant="secondary"
      size="sm"
      icon={ExternalLink}
      aria-describedby={describedBy}
      onClick={() => toast(label, { description: `Would open ${url}` })}
    >
      {label}
    </Button>
  );
}

/** The tools of the cluster, each opened with the host set. The POC shows the target in a toast. */
export function OpenIn({ host }: { host: string }) {
  const { links } = useConfig();
  return (
    <SideCard title="Open in">
      <div role="group" aria-label="Open in" className="flex flex-wrap gap-2">
        <OpenButton label="Grafana" url={grafanaUrl(links, host)} />
        <Tooltip content="Opens the host's logs in Grafana Explore.">
          <OpenButton label="Loki" url={exploreUrl(links, toLogQL({ host }))} />
        </Tooltip>
        <OpenButton label="Prometheus" url={prometheusUrl(links, host)} />
        <OpenButton label="Alertmanager" url={alertmanagerUrl(links, host)} />
      </div>
    </SideCard>
  );
}
