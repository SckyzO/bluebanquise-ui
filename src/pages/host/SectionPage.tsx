import { useMemo, type ReactNode } from 'react';
import { useOutletContext } from 'react-router';
import { Console } from '../../components/Console';
import { knownFacts } from '../../data/inventoryFacts';
import type { ActionJob, LogLine, SlurmJob, Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { useConsole } from '../../data/useConsole';
import { Gpus } from './Gpus';
import type { GpuPresence } from './gpus';
import type { OpenLogbook } from './HostActionDialogs';
import { HostLogs } from './HostLogs';
import { InventoryTab } from './InventoryTab';
import { JobsTab } from './JobsTab';
import { JournalPage } from './JournalPage';
import { Metrics } from './Metrics';
import { OverviewTab } from './OverviewTab';
import { Probes } from './Probes';
import type { HostInput } from './production';
import type { HostSection } from './sections';

const selectHosts = (s: Snapshot) => s.hosts;

/** What the host page's layout gives its section: the data it holds once, for every section. */
export type HostOutlet = {
  section: HostSection;
  input: HostInput;
  /** The host's log lines, oldest first. */
  logs: LogLine[];
  /** The jobs running on the host, newest start first. */
  jobs: SlurmJob[];
  /** The host's actions, for the Journal. */
  actions: ActionJob[];
  paused: boolean;
  /** The host's GPUs, null for a host with none. */
  gpus: GpuPresence | null;
  onLogbook: OpenLogbook;
  /** The to-do card, while the host is out of production. */
  todo: ReactNode | undefined;
};

function ConsoleSection({ host }: { host: string }) {
  const read = useConsole(host);
  // An empty console would say that the log is empty: nothing says so before an answer.
  if (read === null || read.asOf === null) return null;
  return <Console host={host} lines={read.lines} />;
}

/**
 * The panel of the section the URL names. A panel renders only on its own route, so no query
 * runs twice.
 */
export function SectionPage() {
  const { section, input, logs, jobs, actions, paused, gpus, onLogbook, todo } =
    useOutletContext<HostOutlet>();
  const hosts = useSnapshot(selectHosts);
  const known = useMemo(() => knownFacts(hosts), [hosts]);
  const { detail, now } = input;
  const { name } = detail.host;
  switch (section) {
    case 'overview':
      return (
        <OverviewTab
          input={input}
          known={known}
          logs={logs}
          jobs={jobs}
          paused={paused}
          gpus={gpus}
          onLogbook={onLogbook}
          todo={todo}
        />
      );
    case 'probes':
      return detail.supervision === null ? null : (
        <Probes host={name} supervision={detail.supervision} now={now} />
      );
    case 'metrics':
      return <Metrics host={name} paused={paused} />;
    case 'gpus':
      // A host with no GPU: the page goes to the Overview once its GPU answer has come.
      return gpus === null ? null : (
        <Gpus
          host={name}
          inventory={detail.inventory}
          config={detail.supervision?.config ?? null}
          paused={paused}
        />
      );
    case 'jobs':
      return <JobsTab input={input} jobs={jobs} />;
    case 'journal':
      return <JournalPage input={input} actions={actions} onLogbook={onLogbook} />;
    case 'logs':
      return <HostLogs host={name} logs={logs} />;
    case 'console':
      return <ConsoleSection host={name} />;
    case 'inventory':
      return <InventoryTab detail={detail} known={known} />;
  }
}
