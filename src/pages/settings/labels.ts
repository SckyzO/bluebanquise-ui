// What the settings are called, for the admin's form and for the read-only page of a live site.
import type {
  AlertsGroupBy,
  Config,
  KpiKey,
  MapLayoutSetting,
  MapsConfig,
  NeedsRows,
  OperationsConfig,
  NodesLayoutSetting,
  OutOfProductionSetting,
  OverviewConfig,
  PartitionsLayoutSetting,
  TilesColor,
  TilesLook,
} from '../../config';
import type { PresetId } from '../../components/nodeMapStyle';
import type { VerdictColor } from '../../data/verdict';

export const SERVICES: { key: keyof Config['links']; label: string }[] = [
  { key: 'grafana', label: 'Grafana' },
  { key: 'explore', label: 'Loki' },
  { key: 'alertmanager', label: 'Alertmanager' },
  { key: 'prometheus', label: 'Prometheus' },
  { key: 'thanos', label: 'Thanos' },
];

export const WIKI_LABEL = 'Wiki of BBUI';

export const LAYOUTS: { value: PartitionsLayoutSetting; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'cards', label: 'Cards' },
  { value: 'table', label: 'Table' },
];

export const NODES_LAYOUT_LABEL = 'Nodes of a small cluster';

export const NODES_LAYOUT_OPTIONS: { value: NodesLayoutSetting; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'table', label: 'Table' },
  { value: 'tiles', label: 'Tiles' },
  { value: 'map', label: 'Map' },
];

export const GROUP_BY_LABEL = 'Group the alerts';

export const GROUP_BY_OPTIONS: { value: AlertsGroupBy; label: string }[] = [
  { value: 'name', label: 'By name' },
  { value: 'cause', label: 'By cause' },
];

export const OUT_OPTIONS: { value: OutOfProductionSetting; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'node', label: 'By node' },
  { value: 'reason', label: 'By reason' },
];

export const VERDICT_COLOR_LABEL = 'Color of a host out of production';

export const VERDICT_COLOR_OPTIONS: { value: VerdictColor; label: string }[] = [
  { value: 'risk', label: 'By risk' },
  { value: 'amber', label: 'Always amber' },
  { value: 'worst', label: 'Worst system' },
];

export const OVERVIEW: Record<keyof OverviewConfig, string> = {
  downRedPercent: 'The nodes tile turns red at',
  downRedRack: 'Red too when a whole rack is down',
  tilesLook: 'Charts in the tiles',
  cpuGpuTile: 'CPU and GPU tile',
  tilesColor: 'Colored tiles',
  needsRows: 'Rows in What needs someone',
  serviceJobs: 'Scrape jobs of the services',
  serviceHosts: 'Hosts with their services',
  map: 'Cluster map on the Overview',
  widgets: 'Widgets of the Overview',
  forms: 'Forms of the widgets',
};

export const LOOK_LABELS: Record<TilesLook, string> = {
  bars: 'Bars',
  rings: 'Rings',
  mixed: 'Mixed',
  'bars-compact': 'Bars compact',
  'rings-compact': 'Rings compact',
};

/** By the style of the node map, which says how a tile tells its state. */
export const TILES_COLOR_WORDS: Record<PresetId, string> = {
  bluebanquise: 'Red, orange or green, by their state',
  colorblind: 'Orange, yellow or blue, by their state',
  contrast: 'Red or orange, by their state',
  shapes: 'A shape, by their state',
};

export const TILES_COLOR_OPTIONS: { value: TilesColor; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'alerts', label: 'Alerts' },
  { value: 'all', label: 'All' },
];

export const NEEDS_ROWS_WORDS = 'Auto: as many as the window holds, 5 to 10';

export const NEEDS_ROWS_OPTIONS: { value: `${NeedsRows}`; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: '5', label: '5' },
  { value: '10', label: '10' },
];

/** A boolean as the draft holds it. */
export const YES_NO: { value: 'true' | 'false'; label: string }[] = [
  { value: 'true', label: 'Yes' },
  { value: 'false', label: 'No' },
];

export const MAPS: Record<keyof MapsConfig, string> = {
  layout: 'Layout',
  hostsMax: 'A tile per host up to',
  marksMax: 'A mark per host up to',
};

export const MAP_LAYOUT_OPTIONS: { value: MapLayoutSetting; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'hosts', label: 'Hosts' },
  { value: 'marks', label: 'Marks' },
  { value: 'racks', label: 'Racks' },
  { value: 'bars', label: 'Bars' },
  { value: 'dots', label: 'Dots' },
];

// `rule`: what the range alone does not say.
export type Threshold = {
  key: keyof OperationsConfig;
  label: string;
  unit: 'min' | '%';
  rule?: string;
};

export const GROUPING: Threshold[] = [
  { key: 'stormWindowMin', label: 'Group the same cause within', unit: 'min' },
  { key: 'stormRackPercent', label: 'A rack counts as whole past', unit: '%' },
];

export const AGES: Threshold[] = [
  { key: 'ageAmberMin', label: 'Age turns amber at', unit: 'min', rule: 'below the red age' },
  { key: 'ageRedMin', label: 'Age turns red at', unit: 'min' },
  { key: 'noUpdateMin', label: 'No update after', unit: 'min' },
];

/** The title of the expressions of `TILES`. */
export const METRICS = 'Metrics';

export const TILES: { key: KpiKey; label: string }[] = [
  { key: 'cpuAllocated', label: 'CPU allocated' },
  { key: 'gpuAllocated', label: 'GPU allocated' },
  { key: 'clusterPower', label: 'Power' },
  { key: 'jobsRunning', label: 'Jobs running' },
  { key: 'jobsPending', label: 'Jobs pending' },
];
