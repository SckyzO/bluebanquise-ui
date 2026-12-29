import type { SourceId } from './model';

/** The sources of a site by name, in the order of the Overview's line. */
export const SOURCE_NAMES: readonly { id: SourceId; name: string }[] = [
  { id: 'supervision', name: 'Supervision' },
  { id: 'operation', name: 'Operation' },
  { id: 'slurm', name: 'Slurm' },
  { id: 'alertmanager', name: 'Alertmanager' },
  { id: 'prometheus', name: 'Prometheus' },
  { id: 'loki', name: 'Loki' },
];
