import type { ReactNode } from 'react';
import { useOutletContext } from 'react-router';
import { Console } from '../../components/Console';
import type { ActionJob, LogLine, SlurmJob } from '../../data/model';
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
  onLogbook: OpenLogbook;
  /** The to-do card, while the host is out of production. */
  todo: ReactNode | undefined;
  /** The links row, given on the Overview only: it comes after the tiles and the card there. */
  links: ReactNode | undefined;
};

/**
 * The panel of the section the URL names. A panel renders only on its own route, so no query
 * runs twice.
 */
export function SectionPage() {
  const { section, input, logs, jobs, actions, paused, onLogbook, todo, links } =
    useOutletContext<HostOutlet>();
  const { detail, now } = input;
  const { name } = detail.host;
  switch (section) {
    case 'overview':
      return (
        <OverviewTab
          input={input}
          logs={logs}
          jobs={jobs}
          paused={paused}
          onLogbook={onLogbook}
          todo={todo}
          links={links}
        />
      );
    case 'probes':
      return <Probes supervision={detail.supervision} group={detail.inventory.group} now={now} />;
    case 'metrics':
      return <Metrics host={name} paused={paused} />;
    case 'jobs':
      return <JobsTab input={input} jobs={jobs} />;
    case 'journal':
      return <JournalPage input={input} actions={actions} onLogbook={onLogbook} />;
    case 'logs':
      return <HostLogs host={name} logs={logs} />;
    case 'console':
      return <Console host={name} lines={detail.console} />;
    case 'inventory':
      return <InventoryTab detail={detail} />;
  }
}
