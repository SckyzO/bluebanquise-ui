import { FormRow, NumberInput, SegmentedControl, Select, Toggle } from '@sckyzo/cosmos-react';
import type { Ref } from 'react';
import { useNodeMapStyle } from '../../../app/useNodeMapStyle';
import {
  DOWN_RED_RANGE,
  MAPS_RANGES,
  TILES_LOOKS,
  useConfig,
  type AlertsGroupBy,
  type MapLayoutSetting,
  type NeedsRows,
  type NodesLayoutSetting,
  type OutOfProductionSetting,
  type PartitionsLayoutSetting,
  type TilesColor,
  type TilesLook,
} from '../../../config';
import type { VerdictColor } from '../../../data/verdict';
import { isCompact } from '../../overview/overviewChoices';
import type { SettingsFields } from '../fields';
import {
  GROUP_BY_LABEL,
  GROUP_BY_OPTIONS,
  LAYOUTS,
  LOOK_LABELS,
  MAP_LAYOUT_OPTIONS,
  MAPS,
  NEEDS_ROWS_OPTIONS,
  NEEDS_ROWS_WORDS,
  NODES_LAYOUT_LABEL,
  NODES_LAYOUT_OPTIONS,
  OUT_OPTIONS,
  OVERVIEW,
  TILES_COLOR_OPTIONS,
  TILES_COLOR_WORDS,
  VERDICT_COLOR_LABEL,
  VERDICT_COLOR_OPTIONS,
} from '../labels';
import { MapAndWidgets } from '../MapAndWidgets';
import { SettingsSection } from '../SettingsSection';
import {
  ALERTS_GROUP,
  CARDS_MAX,
  CPU_GPU_TILE,
  DOWN_RED_PERCENT,
  DOWN_RED_RACK,
  HOSTS_MAX,
  MAP_LAYOUT,
  MARKS_MAX,
  NEEDS_ROWS_FIELD,
  NODES_LAYOUT,
  OUT_OF_PRODUCTION,
  PARTITIONS_LAYOUT,
  TILES_COLOR,
  TILES_LOOK,
  VERDICT_COLOR,
} from '../useConfigDraft';
import { inputId } from '../useSaveSession';

const VERDICT_COLOR_DESCRIPTION =
  'By risk: red while the node still takes jobs, or a critical alert fires and nobody is on it; amber otherwise';

const CARDS_DESCRIPTION = 'With Auto, the most partitions shown as cards. More than that, a table.';

const OUT_DESCRIPTION =
  'With Auto, by node while the map has a mark per host, by reason on a larger cluster';

const NODES_DESCRIPTION =
  'Up to 200 hosts. With Auto, a table while the map has a tile per host, the map above.';

/** The most that the field takes. config.json takes more: a larger value in use stays. */
const CARDS_MOST = 999;

const { min, max } = DOWN_RED_RANGE;
const { hostsMax, marksMax } = MAPS_RANGES;

const LOOK_OPTIONS = TILES_LOOKS.map((look) => ({ value: look, label: LOOK_LABELS[look] }));

const MAP_NUMBERS = [
  {
    field: HOSTS_MAX,
    label: MAPS.hostsMax,
    range: hostsMax,
    description: `From ${hostsMax.min} to ${hostsMax.max} hosts, 0 for never`,
  },
  {
    field: MARKS_MAX,
    label: MAPS.marksMax,
    range: marksMax,
    description: `From ${marksMax.min} to ${marksMax.max} hosts`,
  },
];

/** How the Overview, the cluster map, the Slurm page, the Alerts page and the host page lay out and color it all. */
export function PagesTab({
  fields,
  headingRef,
}: {
  fields: SettingsFields;
  headingRef: Ref<HTMLHeadingElement>;
}) {
  const { draft, edit, pick } = fields;
  const { slurm } = useConfig();
  const compact = isCompact(draft[TILES_LOOK] as TilesLook);
  // What the site gives, whatever style this admin has for themselves.
  const { site } = useNodeMapStyle();
  return (
    <>
      <SettingsSection
        id="overview"
        title="Overview"
        help="overview"
        description="When the compute nodes that are down turn their tile red, and how the page starts for whoever has not changed it"
        headingRef={headingRef}
      >
        <FormRow
          label={OVERVIEW.downRedPercent}
          description={`From ${min} to ${max} percent of the nodes down`}
        >
          <NumberInput
            id={inputId(DOWN_RED_PERCENT)}
            value={Number(draft[DOWN_RED_PERCENT])}
            min={min}
            max={max}
            integer
            unit="%"
            controlWidth="w-44"
            onChange={(v) => edit(DOWN_RED_PERCENT, String(v))}
          />
        </FormRow>
        <FormRow
          label={OVERVIEW.downRedRack}
          description="From how many nodes a rack counts as whole is set in Operations"
        >
          <Toggle
            checked={draft[DOWN_RED_RACK] === 'true'}
            onChange={(on) => pick(DOWN_RED_RACK, String(on))}
          />
        </FormRow>
        <FormRow label={OVERVIEW.tilesLook}>
          <Select
            fullWidth={false}
            options={LOOK_OPTIONS}
            value={draft[TILES_LOOK]}
            onChange={(e) => pick(TILES_LOOK, e.target.value)}
          />
        </FormRow>
        <FormRow
          label={OVERVIEW.cpuGpuTile}
          description="Not in a compact look, where Load and power says both"
        >
          <Toggle
            disabled={compact}
            checked={draft[CPU_GPU_TILE] === 'true' && !compact}
            onChange={(on) => pick(CPU_GPU_TILE, String(on))}
          />
        </FormRow>
        <FormRow label={OVERVIEW.tilesColor} description={TILES_COLOR_WORDS[site.preset]}>
          <SegmentedControl
            options={TILES_COLOR_OPTIONS}
            value={draft[TILES_COLOR] as TilesColor}
            onChange={(value) => pick(TILES_COLOR, value)}
          />
        </FormRow>
        <FormRow label={OVERVIEW.needsRows} description={NEEDS_ROWS_WORDS}>
          <SegmentedControl
            options={NEEDS_ROWS_OPTIONS}
            value={draft[NEEDS_ROWS_FIELD] as `${NeedsRows}`}
            onChange={(value) => pick(NEEDS_ROWS_FIELD, value)}
          />
        </FormRow>
        <MapAndWidgets fields={fields} />
      </SettingsSection>
      <SettingsSection
        id="maps"
        title="Cluster map"
        help="maps"
        description="How the map of the cluster starts, by its number of hosts"
      >
        <FormRow label={MAPS.layout}>
          <SegmentedControl
            // On a phone the six names fit on one line in small letters only.
            className="max-sm:[&>[role=radio]]:px-1.5 max-sm:[&>[role=radio]]:text-xs"
            options={MAP_LAYOUT_OPTIONS}
            value={draft[MAP_LAYOUT] as MapLayoutSetting}
            onChange={(layout) => pick(MAP_LAYOUT, layout)}
          />
        </FormRow>
        {MAP_NUMBERS.map(({ field, label, range, description }) => (
          <FormRow key={field} label={label} description={description}>
            <NumberInput
              id={inputId(field)}
              value={Number(draft[field])}
              min={range.min}
              max={range.max}
              integer
              unit="hosts"
              controlWidth="w-44"
              onChange={(v) => edit(field, String(v))}
            />
          </FormRow>
        ))}
      </SettingsSection>
      <SettingsSection
        id="slurm"
        title="Slurm"
        help="slurm"
        description="How the Slurm page lists the nodes, the partitions and the nodes out of production"
      >
        <FormRow label={NODES_LAYOUT_LABEL} description={NODES_DESCRIPTION}>
          <SegmentedControl
            options={NODES_LAYOUT_OPTIONS}
            value={draft[NODES_LAYOUT] as NodesLayoutSetting}
            onChange={(layout) => pick(NODES_LAYOUT, layout)}
          />
        </FormRow>
        <FormRow label="Partitions layout">
          <SegmentedControl
            options={LAYOUTS}
            value={draft[PARTITIONS_LAYOUT] as PartitionsLayoutSetting}
            onChange={(layout) => pick(PARTITIONS_LAYOUT, layout)}
          />
        </FormRow>
        <FormRow label="Cards limit" description={CARDS_DESCRIPTION}>
          <NumberInput
            id={inputId(CARDS_MAX)}
            value={Number(draft[CARDS_MAX])}
            min={1}
            max={Math.max(CARDS_MOST, slurm.partitionsCardsMax)}
            integer
            unit="cards"
            controlWidth="w-44"
            onChange={(v) => edit(CARDS_MAX, String(v))}
          />
        </FormRow>
        <FormRow label="Nodes out of production" description={OUT_DESCRIPTION}>
          <SegmentedControl
            options={OUT_OPTIONS}
            value={draft[OUT_OF_PRODUCTION] as OutOfProductionSetting}
            onChange={(view) => pick(OUT_OF_PRODUCTION, view)}
          />
        </FormRow>
      </SettingsSection>
      <SettingsSection
        id="alerts"
        title="Alerts"
        help="alerts"
        description="How the Alerts page starts, for whoever has not changed it"
      >
        <FormRow
          label={GROUP_BY_LABEL}
          description="By cause, as Operations groups the nodes: a rack that is down is one line"
        >
          <SegmentedControl
            options={GROUP_BY_OPTIONS}
            value={draft[ALERTS_GROUP] as AlertsGroupBy}
            onChange={(by) => pick(ALERTS_GROUP, by)}
          />
        </FormRow>
      </SettingsSection>
      <SettingsSection
        id="host-page"
        title="Host page"
        help="host-page"
        description="How the host page says whether a host is in production"
      >
        <FormRow label={VERDICT_COLOR_LABEL} description={VERDICT_COLOR_DESCRIPTION}>
          <SegmentedControl
            options={VERDICT_COLOR_OPTIONS}
            value={draft[VERDICT_COLOR] as VerdictColor}
            onChange={(color) => pick(VERDICT_COLOR, color)}
          />
        </FormRow>
      </SettingsSection>
    </>
  );
}
