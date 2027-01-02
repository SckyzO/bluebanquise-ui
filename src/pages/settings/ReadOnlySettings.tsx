import { AlertBanner, Badge, DescriptionList, PageContainer } from '@sckyzo/cosmos-react';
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
import { LIVE_DEFAULTS, useConfig, type Config, type CustomLink } from '../../config';
import { selectorText } from '../../data/logql';
import { formatMatchers } from '../../data/matchers';
import type { ServiceJobs } from '../../data/servicesDay';
import { ConfigFileCard } from './ConfigFileCard';
import type { HelpId } from './help';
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
  WIKI_LABEL,
  YES_NO,
} from './labels';
import { SettingsSection } from './SettingsSection';
import { PageHead } from '../../components/PageHead';
import { PageFrame } from '../../components/PageFrame';

/** The settings of a live site, for its admin: the values in use, which only the server changes. */
export function ReadOnlySettings() {
  const {
    clusterName,
    links,
    customLinks,
    wikiUrl,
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
      <PageFrame>
        <PageHead title="Settings" />
        {/* A fixed sentence: the default role, `alert`, would announce it. */}
        <AlertBanner intent="info" role="none">
          These settings come from the site&apos;s <code>config.json</code>. To change one, edit its
          template or the <code>BBUI_*</code> variables on the server, then restart BBUI. In gray,
          what the site leaves as BBUI came.
        </AlertBanner>
        {/* Columns, not a grid, whose rows would leave a hole under each shorter card. */}
        <div className="gap-6 xl:columns-2 [&>*]:break-inside-avoid [&>:not(:last-child)]:mb-6">
          <ValuesCard id="general" title="General">
            <Item label="Cluster name" of={(c) => c.clusterName}>
              {clusterName}
            </Item>
            {SERVICES.map(({ key, label }) => (
              <Written
                key={key}
                label={label}
                of={(c) => c.links[key]}
                text={links[key]}
                none="Not set"
              />
            ))}
            <Item label="Custom links" of={(c) => c.customLinks}>
              <CustomLinks links={customLinks} />
            </Item>
            <Written label={WIKI_LABEL} of={(c) => c.wikiUrl} text={wikiUrl} />
          </ValuesCard>
          <ValuesCard id="overview" title="Overview">
            <Item label={OVERVIEW.downRedPercent} of={(c) => c.overview.downRedPercent}>
              {`${overview.downRedPercent} % of the nodes down`}
            </Item>
            <Item label={OVERVIEW.downRedRack} of={(c) => c.overview.downRedRack}>
              {labelOf(YES_NO, `${overview.downRedRack}`)}
            </Item>
            <Item label={OVERVIEW.tilesLook} of={(c) => c.overview.tilesLook}>
              {LOOK_LABELS[overview.tilesLook]}
            </Item>
            <Item label={OVERVIEW.cpuGpuTile} of={(c) => c.overview.cpuGpuTile}>
              {labelOf(YES_NO, `${overview.cpuGpuTile}`)}
            </Item>
            <Item label={OVERVIEW.tilesColor} of={(c) => c.overview.tilesColor}>
              {labelOf(TILES_COLOR_OPTIONS, overview.tilesColor)}
            </Item>
            <Item label={OVERVIEW.needsRows} of={(c) => c.overview.needsRows}>
              {labelOf(NEEDS_ROWS_OPTIONS, `${overview.needsRows}`)}
            </Item>
            <Written
              label={OVERVIEW.serviceJobs}
              of={(c) => c.overview.serviceJobs}
              text={jobsText(overview.serviceJobs)}
            />
            <Written
              label={OVERVIEW.serviceHosts}
              of={(c) => c.overview.serviceHosts}
              text={overview.serviceHosts}
            />
            <Item label={OVERVIEW.map} of={(c) => c.overview.map}>
              {labelOf(YES_NO, `${overview.map}`)}
            </Item>
            <Item label={OVERVIEW.widgets} of={(c) => c.overview.widgets}>
              <Widgets lines={overview.widgets} />
            </Item>
            <Item label={OVERVIEW.forms} of={(c) => c.overview.forms}>
              <Forms forms={overview.forms} />
            </Item>
          </ValuesCard>
          <ValuesCard id="maps" title="Cluster map">
            <Item label="Layout" of={(c) => c.maps.layout}>
              {labelOf(MAP_LAYOUT_OPTIONS, maps.layout)}
            </Item>
            <Item label={MAPS.hostsMax} of={(c) => c.maps.hostsMax}>
              {`${maps.hostsMax} hosts`}
            </Item>
            <Item label={MAPS.marksMax} of={(c) => c.maps.marksMax}>
              {`${maps.marksMax} hosts`}
            </Item>
          </ValuesCard>
          <ValuesCard id="slurm" title="Slurm">
            <Item label={NODES_LAYOUT_LABEL} of={(c) => c.slurm.nodesLayout}>
              {labelOf(NODES_LAYOUT_OPTIONS, slurm.nodesLayout)}
            </Item>
            <Item label="Partitions layout" of={(c) => c.slurm.partitionsLayout}>
              {labelOf(LAYOUTS, slurm.partitionsLayout)}
            </Item>
            <Item label="Cards limit" of={(c) => c.slurm.partitionsCardsMax}>
              {`${slurm.partitionsCardsMax}, with Auto`}
            </Item>
            <Item label="Nodes out of production" of={(c) => c.slurm.outOfProduction}>
              {labelOf(OUT_OPTIONS, slurm.outOfProduction)}
            </Item>
            <Item label="Slurm time zone" of={(c) => c.slurm.timeZone}>
              {slurm.timeZone ?? "Not set, the browser's own"}
            </Item>
          </ValuesCard>
          <ValuesCard id="alerts" title="Alerts">
            <Item label={GROUP_BY_LABEL} of={(c) => c.alerts.groupBy}>
              {labelOf(GROUP_BY_OPTIONS, alerts.groupBy)}
            </Item>
          </ValuesCard>
          <ValuesCard id="host-page" title="Host page">
            <Item label={VERDICT_COLOR_LABEL} of={(c) => c.hosts.verdictColor}>
              {labelOf(VERDICT_COLOR_OPTIONS, hosts.verdictColor)}
            </Item>
          </ValuesCard>
          <ValuesCard id="node-map" title="Node map">
            <Item label="Preset" of={(c) => c.nodeMapStyle.preset}>
              {PRESETS[nodeMapStyle.preset].label}
            </Item>
            <Item label="Edited states" of={(c) => c.nodeMapStyle.states}>
              <EditedStates style={nodeMapStyle} />
            </Item>
          </ValuesCard>
          <ValuesCard id="operations" title="Operations">
            {[...GROUPING, ...AGES].map(({ key, label, unit }) => (
              <Item key={key} label={label} of={(c) => c.operations[key]}>
                {`${operations[key]} ${unit}`}
              </Item>
            ))}
          </ValuesCard>
          <ValuesCard id="alerts-and-hosts" title="Alerts and hosts">
            <Written
              label="Host down alert"
              of={(c) => c.alerts.hostDown}
              text={formatMatchers(alerts.hostDown)}
            />
            <Written
              label="Ignored alerts"
              of={(c) => c.alerts.ignore}
              text={alerts.ignore && formatMatchers(alerts.ignore)}
            />
            <Written
              label="Cluster-wide alerts"
              of={(c) => c.alerts.clusterWide}
              text={alerts.clusterWide.join(', ')}
            />
            <Written
              label="Labels that name the host"
              of={(c) => c.hosts.labels}
              text={hosts.labels.join(', ')}
              none="None, instance only"
            />
            <Written label="Name of a BMC" of={(c) => c.hosts.bmcName} text={hosts.bmcName} />
            <Written
              label="Racks: groups that start with"
              of={(c) => c.hosts.rackPrefix}
              text={hosts.rackPrefix.join(', ')}
            />
            <Written
              label="Islands: groups that start with"
              of={(c) => c.hosts.islandPrefix}
              text={hosts.islandPrefix.join(', ')}
            />
          </ValuesCard>
          <ValuesCard id="logs" title="Logs">
            <Written label="Selector" of={(c) => c.logs.selector} text={selectorText(logs)} />
            <Written
              label="Label of the host"
              of={(c) => c.logs.labels.host}
              text={logs.labels.host}
            />
            <Written
              label="Label of the unit"
              of={(c) => c.logs.labels.unit}
              text={logs.labels.unit}
            />
            <Written
              label="Label of the level"
              of={(c) => c.logs.labels.level}
              text={logs.labels.level}
            />
            <Written
              label="Label of the group"
              of={(c) => c.logs.labels.group}
              text={logs.labels.group}
              none="Not set"
            />
            <Written
              label="Loki in Grafana"
              of={(c) => c.logs.datasource}
              text={logs.datasource}
              none="Not set"
            />
          </ValuesCard>
          <ValuesCard id="tile-expressions" title={METRICS}>
            {TILES.map(({ key, label }) => (
              <Written key={key} label={label} of={(c) => c.kpis[key]} text={kpis[key]} />
            ))}
            <Written
              label="Storage used"
              of={(c) => c.kpis.storageUsed}
              text={kpis.storageUsed}
              none="Not set"
            />
            <Written
              label="Storage free"
              of={(c) => c.kpis.storageFree}
              text={kpis.storageFree}
              none="Not set"
            />
          </ValuesCard>
          <ConfigFileCard holds="The values in use here, in the shape of the deployed file" />
        </div>
      </PageFrame>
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

function ValuesCard({ id, title, children }: { id: HelpId; title: string; children: ReactNode }) {
  return (
    <SettingsSection id={id} title={title} help={id}>
      <DescriptionList layout="columns">{children}</DescriptionList>
    </SettingsSection>
  );
}

/** The part of the configuration that a line shows. */
type Of = (config: Config) => unknown;

const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** A value in use: in gray, with a word for a screen reader, when it is the one BBUI came with. */
function Item({
  label,
  of,
  mono,
  children,
}: {
  label: string;
  of: Of;
  mono?: boolean;
  children: ReactNode;
}) {
  const isDefault = sameValue(of(useConfig()), of(LIVE_DEFAULTS));
  return (
    <DescriptionList.Item label={label} mono={mono}>
      {isDefault ? (
        <>
          <div className="font-normal text-(--color-text-secondary)">{children}</div>
          {/* Left out of what one copies. */}
          <span className="sr-only select-none"> (default)</span>
        </>
      ) : (
        children
      )}
    </DescriptionList.Item>
  );
}

/** A value as config.json has it, in monospace, or the word for none. */
function Written({
  label,
  of,
  text,
  none = 'None',
}: {
  label: string;
  of: Of;
  text: string | null;
  none?: string;
}) {
  const empty = text === null || text === '';
  return (
    <Item label={label} of={of} mono={!empty}>
      {empty ? none : text}
    </Item>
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
