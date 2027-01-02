import {
  AlertBanner,
  Badge,
  DescriptionList,
  PageContainer,
  PageHeader,
} from '@sckyzo/cosmos-react';
import type { ReactNode } from 'react';
import { LAYER_LABELS, LAYER_STATES, type Layer } from '../../components/mapLayers';
import {
  lookOf,
  lookWords,
  presetLook,
  PRESETS,
  sameLook,
  type NodeMapStyle,
} from '../../components/nodeMapStyle';
import {
  WIDGET_INFO,
  widgetsWithForms,
  type WidgetForms,
  type WidgetLines,
} from '../../components/widgetLines';
import { useConfig, type CustomLink } from '../../config';
import { selectorText } from '../../data/logql';
import { formatMatchers } from '../../data/matchers';
import type { ServiceJobs } from '../../data/servicesDay';
import { ConfigFileCard } from './ConfigFileCard';
import {
  AGES,
  GROUPING,
  LAYOUTS,
  LOOK_LABELS,
  GROUP_BY_LABEL,
  GROUP_BY_OPTIONS,
  MAP_LAYOUT_OPTIONS,
  MAPS,
  METRICS,
  NODES_LAYOUT_LABEL,
  NODES_LAYOUT_OPTIONS,
  OUT_OPTIONS,
  OVERVIEW,
  SERVICES,
  TILES,
  NEEDS_ROWS_OPTIONS,
  TILES_COLOR_OPTIONS,
  VERDICT_COLOR_LABEL,
  VERDICT_COLOR_OPTIONS,
  YES_NO,
} from './labels';
import { SettingsSection } from './SettingsSection';

/** The settings of a live site, for its admin: the values in use, which only the server changes. */
export function ReadOnlySettings() {
  const {
    clusterName,
    links,
    customLinks,
    slurm,
    hosts,
    kpis,
    alerts,
    logs,
    overview,
    maps,
    operations,
    nodeMapStyle,
  } = useConfig();
  return (
    <PageContainer>
      <div className="flex flex-col gap-4">
        <PageHeader as="h1" title="Settings" />
        {/* A fixed sentence: the default role, `alert`, would announce it. */}
        <AlertBanner intent="info" role="none">
          These settings come from the site&apos;s <code>config.json</code>. To change one, edit its
          template or the <code>BBUI_*</code> variables on the server, then restart BBUI.
        </AlertBanner>
        {/* Columns, not a grid, whose rows would leave a hole under each shorter card. */}
        <div className="gap-6 xl:columns-2 [&>*]:break-inside-avoid [&>:not(:last-child)]:mb-6">
          <ValuesCard id="general" title="General">
            <DescriptionList.Item label="Cluster name">{clusterName}</DescriptionList.Item>
            {SERVICES.map(({ key, label }) => (
              <Written key={key} label={label} text={links[key]} none="Not set" />
            ))}
            <DescriptionList.Item label="Custom links">
              <CustomLinks links={customLinks} />
            </DescriptionList.Item>
          </ValuesCard>
          <ValuesCard id="pages" title="Pages">
            <DescriptionList.Item label={OVERVIEW.downRedPercent}>
              {`${overview.downRedPercent} % of the nodes down`}
            </DescriptionList.Item>
            <DescriptionList.Item label={OVERVIEW.downRedRack}>
              {labelOf(YES_NO, `${overview.downRedRack}`)}
            </DescriptionList.Item>
            <DescriptionList.Item label={OVERVIEW.tilesLook}>
              {LOOK_LABELS[overview.tilesLook]}
            </DescriptionList.Item>
            <DescriptionList.Item label={OVERVIEW.cpuGpuTile}>
              {labelOf(YES_NO, `${overview.cpuGpuTile}`)}
            </DescriptionList.Item>
            <DescriptionList.Item label={OVERVIEW.tilesColor}>
              {labelOf(TILES_COLOR_OPTIONS, overview.tilesColor)}
            </DescriptionList.Item>
            <DescriptionList.Item label={OVERVIEW.needsRows}>
              {labelOf(NEEDS_ROWS_OPTIONS, `${overview.needsRows}`)}
            </DescriptionList.Item>
            <Written label={OVERVIEW.serviceJobs} text={jobsText(overview.serviceJobs)} />
            <Written label={OVERVIEW.serviceHosts} text={overview.serviceHosts} />
            <DescriptionList.Item label={OVERVIEW.map}>
              {labelOf(YES_NO, `${overview.map}`)}
            </DescriptionList.Item>
            <DescriptionList.Item label={OVERVIEW.widgets}>
              <Widgets lines={overview.widgets} />
            </DescriptionList.Item>
            <DescriptionList.Item label={OVERVIEW.forms}>
              <Forms forms={overview.forms} />
            </DescriptionList.Item>
            {/* `Layout` alone would read as the partitions' here. */}
            <DescriptionList.Item label="Cluster map layout">
              {labelOf(MAP_LAYOUT_OPTIONS, maps.layout)}
            </DescriptionList.Item>
            <DescriptionList.Item label={MAPS.hostsMax}>
              {`${maps.hostsMax} hosts`}
            </DescriptionList.Item>
            <DescriptionList.Item label={MAPS.marksMax}>
              {`${maps.marksMax} hosts`}
            </DescriptionList.Item>
            <DescriptionList.Item label={NODES_LAYOUT_LABEL}>
              {labelOf(NODES_LAYOUT_OPTIONS, slurm.nodesLayout)}
            </DescriptionList.Item>
            <DescriptionList.Item label="Partitions layout">
              {labelOf(LAYOUTS, slurm.partitionsLayout)}
            </DescriptionList.Item>
            <DescriptionList.Item label="Cards limit">
              {`${slurm.partitionsCardsMax}, with Auto`}
            </DescriptionList.Item>
            <DescriptionList.Item label="Nodes out of production">
              {labelOf(OUT_OPTIONS, slurm.outOfProduction)}
            </DescriptionList.Item>
            <DescriptionList.Item label="Slurm time zone">
              {slurm.timeZone ?? "Not set, the browser's own"}
            </DescriptionList.Item>
            <DescriptionList.Item label={GROUP_BY_LABEL}>
              {labelOf(GROUP_BY_OPTIONS, alerts.groupBy)}
            </DescriptionList.Item>
            <DescriptionList.Item label={VERDICT_COLOR_LABEL}>
              {labelOf(VERDICT_COLOR_OPTIONS, hosts.verdictColor)}
            </DescriptionList.Item>
          </ValuesCard>
          <ValuesCard id="node-map" title="Node map">
            <DescriptionList.Item label="Preset">
              {PRESETS[nodeMapStyle.preset].label}
            </DescriptionList.Item>
            <DescriptionList.Item label="Edited states">
              <EditedStates style={nodeMapStyle} />
            </DescriptionList.Item>
          </ValuesCard>
          <ValuesCard id="operations" title="Operations">
            {[...GROUPING, ...AGES].map(({ key, label, unit }) => (
              <DescriptionList.Item key={key} label={label}>
                {`${operations[key]} ${unit}`}
              </DescriptionList.Item>
            ))}
          </ValuesCard>
          <ValuesCard id="alerts-and-hosts" title="Alerts and hosts">
            <Written label="Host down alert" text={formatMatchers(alerts.hostDown)} />
            <Written label="Ignored alerts" text={alerts.ignore && formatMatchers(alerts.ignore)} />
            <Written label="Cluster-wide alerts" text={alerts.clusterWide.join(', ')} />
            <Written
              label="Labels that name the host"
              text={hosts.labels.join(', ')}
              none="None, instance only"
            />
            <Written label="Name of a BMC" text={hosts.bmcName} />
            <Written label="Racks: groups that start with" text={hosts.rackPrefix.join(', ')} />
            <Written label="Islands: groups that start with" text={hosts.islandPrefix.join(', ')} />
          </ValuesCard>
          <ValuesCard id="logs" title="Logs">
            <Written label="Selector" text={selectorText(logs)} />
            <Written label="Label of the host" text={logs.labels.host} />
            <Written label="Label of the unit" text={logs.labels.unit} />
            <Written label="Label of the level" text={logs.labels.level} />
            <Written label="Label of the group" text={logs.labels.group} none="Not set" />
            <Written label="Loki in Grafana" text={logs.datasource} none="Not set" />
          </ValuesCard>
          <ValuesCard id="tile-expressions" title={METRICS}>
            {TILES.map(({ key, label }) => (
              <Written key={key} label={label} text={kpis[key]} />
            ))}
            <Written label="Storage used" text={kpis.storageUsed} none="Not set" />
            <Written label="Storage free" text={kpis.storageFree} none="Not set" />
          </ValuesCard>
          <ConfigFileCard holds="The values in use here, in the shape of the deployed file" />
        </div>
      </div>
    </PageContainer>
  );
}

const labelOf = <T extends string>(options: { value: T; label: string }[], value: T) =>
  options.find((option) => option.value === value)!.label;

/** The jobs that the site has, without their services: most have the name in them. */
const jobsText = (jobs: ServiceJobs) =>
  Object.values(jobs)
    .filter((job) => job !== null)
    .join(', ');

function ValuesCard({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <SettingsSection id={id} title={title}>
      <DescriptionList layout="columns">{children}</DescriptionList>
    </SettingsSection>
  );
}

/** A value as config.json has it, in monospace, or the word for none. */
function Written({
  label,
  text,
  none = 'None',
}: {
  label: string;
  text: string | null;
  none?: string;
}) {
  const empty = text === null || text === '';
  return (
    <DescriptionList.Item label={label} mono={!empty}>
      {empty ? none : text}
    </DescriptionList.Item>
  );
}

function CustomLinks({ links }: { links: CustomLink[] }) {
  if (links.length === 0) return 'None';
  return (
    <ul aria-label="Custom links" className="flex flex-col gap-2">
      {links.map(({ name, url, operatorsOnly }, i) => (
        // Two links may have the same name.
        <li key={i}>
          {name}{' '}
          {operatorsOnly === true && (
            <Badge intent="neutral" size="sm">
              Operators only
            </Badge>
          )}
          <span className="block font-mono text-xs">{url}</span>
        </li>
      ))}
    </ul>
  );
}

function formName(id: keyof WidgetForms, forms: WidgetForms): string {
  const names: Readonly<Record<string, string>> = WIDGET_INFO[id].forms;
  return names[forms[id]]!;
}

const Forms = ({ forms }: { forms: WidgetForms }) => (
  <ul aria-label={OVERVIEW.forms}>
    {widgetsWithForms.map((id) => (
      <li key={id}>{`${WIDGET_INFO[id].title}: ${formName(id, forms)}`}</li>
    ))}
  </ul>
);

/** The lines of widgets by number: the first line of the page is the list and the map. */
function Widgets({ lines }: { lines: WidgetLines }) {
  if (lines.length === 0) return 'None';
  return (
    <ul aria-label={OVERVIEW.widgets}>
      {lines.map((line, i) => (
        <li key={line.join(' ')}>
          {`Line ${i + 2}: ${line.map((id) => WIDGET_INFO[id].title).join(', ')}`}
        </li>
      ))}
    </ul>
  );
}

/** The states drawn otherwise than by the preset, in the order of the legends. */
function EditedStates({ style }: { style: NodeMapStyle }) {
  const edited = (Object.keys(LAYER_STATES) as Layer[]).flatMap((layer) =>
    LAYER_STATES[layer]
      .filter(({ id }) => !sameLook(lookOf(style, layer, id), presetLook(style.preset, layer, id)))
      .map(
        ({ id, label }) =>
          `${LAYER_LABELS[layer]}, ${label}: ${lookWords(lookOf(style, layer, id))}`
      )
  );
  if (edited.length === 0) return 'None';
  return (
    <ul aria-label="Edited states">
      {edited.map((text) => (
        <li key={text}>{text}</li>
      ))}
    </ul>
  );
}
