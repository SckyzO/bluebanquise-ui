import { Tooltip } from '@sckyzo/cosmos-react';
import { alertmanagerUrl, exploreUrl, grafanaUrl, prometheusUrl } from '../../app/links';
import { useConfig } from '../../config';
import { ExternalLinkButton } from '../../components/ExternalLinkButton';
import { toLogQL } from '../logql';
import { SideCard } from './SideCard';

/** The tools of the cluster, each opened with the host set. The POC shows the target in a toast. */
export function OpenIn({ host }: { host: string }) {
  const { links } = useConfig();
  return (
    <SideCard title="Open in">
      {/* The mockup's row of buttons: they wrap, three on the first line and Alertmanager on the
          next, with 8 px between them. */}
      <div role="group" aria-label="Open in" className="flex flex-wrap gap-2">
        <ExternalLinkButton variant="secondary" label="Grafana" url={grafanaUrl(links, host)} />
        <Tooltip content="Opens the host's logs in Grafana Explore.">
          <ExternalLinkButton variant="secondary" label="Loki" url={exploreUrl(links, toLogQL({ host }))} />
        </Tooltip>
        <ExternalLinkButton variant="secondary" label="Prometheus" url={prometheusUrl(links, host)} />
        <ExternalLinkButton variant="secondary" label="Alertmanager" url={alertmanagerUrl(links, host)} />
      </div>
    </SideCard>
  );
}
