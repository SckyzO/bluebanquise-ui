import { Tooltip } from '@sckyzo/cosmos-react';
import { alertmanagerUrl, exploreUrl, grafanaUrl, prometheusUrl } from '../../app/links';
import { useConfig } from '../../config';
import { ExternalLinkButton } from '../../components/ExternalLinkButton';
import { Panel } from '../../components/Panel';
import { toLogQL } from '../logql';

/** The tools of the cluster, each opened with the host set. The POC shows the target in a toast. */
export function OpenIn({ host }: { host: string }) {
  const { links } = useConfig();
  return (
    <Panel title="Open in">
      <div role="group" aria-label="Open in" className="-ms-2 flex flex-wrap gap-1">
        <ExternalLinkButton label="Grafana" url={grafanaUrl(links, host)} />
        <Tooltip content="Opens the host's logs in Grafana Explore.">
          <span className="inline-flex">
            <ExternalLinkButton label="Loki" url={exploreUrl(links, toLogQL({ host }))} />
          </span>
        </Tooltip>
        <ExternalLinkButton label="Prometheus" url={prometheusUrl(links, host)} />
        <ExternalLinkButton label="Alertmanager" url={alertmanagerUrl(links, host)} />
      </div>
    </Panel>
  );
}
