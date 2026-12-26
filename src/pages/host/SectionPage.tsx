import { useMemo, type ReactNode } from 'react';
import { ErrorState } from '@sckyzo/cosmos-react';
import { useOutletContext } from 'react-router';
import { Needs } from '../../app/notConnected';
import { Console } from '../../components/Console';
import { NoDataYet } from '../../components/NoDataYet';
import { Panel } from '../../components/Panel';
import { RefreshError } from '../../components/RefreshError';
import { PACK_NAMES } from '../../data/actionNames';
import { knownFacts } from '../../data/inventoryFacts';
import type { ActionJob, LogLine, SlurmJob, Snapshot } from '../../data/model';
import { heldError } from '../../data/refreshError';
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
import { NoHostData } from './NoHostData';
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
  /** Why Prometheus could not say what GPUs the host has, null when it could. */
  gpusError: string | null;
  /** The sections that this site or this host does not have. */
  absent: ReadonlySet<HostSection>;
  onLogbook: OpenLogbook;
  /** The to-do card, while the host is out of production. */
  todo: ReactNode | undefined;
};

const selectOperation = (s: Snapshot) => s.reads.operationSummary;

function ConsoleSection({ host }: { host: string }) {
  const read = useConsole(host);
  const summary = useSnapshot(selectOperation);
  const source = PACK_NAMES.operation;
  if (read === null) {
    // Asked for once Operation answers: until then the reason is its own. With its answer, the first
    // of the log is a moment away.
    const answers = summary.asOf !== null && summary.failure === null;
    return answers ? null : <NoDataYet waiting={{ read: summary, source }} />;
  }
  // An empty console would say that the log is empty: nothing says so before an answer.
  if (read.asOf === null) return <NoDataYet waiting={{ read, source }} />;
  return (
    <>
      <RefreshError error={heldError(read, source)} className="mb-2" />
      <Console host={host} lines={read.lines} />
    </>
  );
}

/**
 * The panel of the section the URL names. A panel renders only on its own route, so no query
 * runs twice.
 */
export function SectionPage() {
  const { section, input, logs, jobs, actions, paused, gpus, gpusError, absent, onLogbook, todo } =
    useOutletContext<HostOutlet>();
  const hosts = useSnapshot(selectHosts);
  const known = useMemo(() => knownFacts(hosts), [hosts]);
  const { detail, now } = input;
  const { name } = detail.host;
  // Nothing says yet that the host has GPUs, nor that it has none.
  if (section === 'gpus' && gpus === null && gpusError !== null) {
    return (
      <Panel title="GPUs">
        <ErrorState compact title="Could not read the GPUs" description={gpusError} />
      </Panel>
    );
  }
  // The page is on its way to the Overview.
  if (absent.has(section)) return null;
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
          absent={absent}
          onLogbook={onLogbook}
          todo={todo}
        />
      );
    case 'probes':
      return detail.supervision === null ? (
        <Panel title="Probes">
          <NoHostData read={detail.reads.supervision} />
        </Panel>
      ) : (
        <Probes
          host={name}
          supervision={detail.supervision}
          read={detail.reads.supervision}
          now={now}
        />
      );
    case 'metrics':
      return <Metrics host={name} paused={paused} />;
    case 'gpus':
      return (
        <Gpus
          host={name}
          inventory={detail.inventory}
          config={detail.supervision?.config ?? null}
          paused={paused}
        />
      );
    case 'jobs':
      return (
        <Needs part="slurmrestd" title="Jobs">
          <JobsTab input={input} jobs={jobs} />
        </Needs>
      );
    case 'journal':
      return <JournalPage input={input} actions={actions} onLogbook={onLogbook} />;
    case 'logs':
      return (
        <Needs part="loki" title="Logs">
          <HostLogs host={name} logs={logs} />
        </Needs>
      );
    case 'console':
      return <ConsoleSection host={name} />;
    case 'inventory':
      return <InventoryTab detail={detail} known={known} watched={!absent.has('probes')} />;
  }
}
