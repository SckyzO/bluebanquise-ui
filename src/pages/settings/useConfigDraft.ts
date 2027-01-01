import { useEffect, useMemo, useState } from 'react';
import type { ConfigOverrides } from '../../app/configOverrides';
import { useConfigOverrides } from '../../app/configOverridesContext';
import { SOURCES, loadSources, saveSources, type SourceKey } from '../../app/sources';
import type { MarkStyle } from '@sckyzo/cosmos-react';
import { LAYER_LABELS, LAYER_STATES, stateLabel, type Layer } from '../../components/mapLayers';
import {
  PRESET_IDS,
  PUBLIC_LAYER,
  findings,
  lookOf,
  presetLook,
  publicState,
  withLook,
  type NodeMapStyle,
  type PresetId,
} from '../../components/nodeMapStyle';
import {
  CUSTOM_LINK_NAME_MAX,
  KPI_EXPRESSION_MAX_LENGTH,
  isCustomLinkName,
  isHttpUrl,
  toExpression,
  toIntInRange,
  useConfig,
  type AlertsGroupBy,
  type Config,
  type CustomLink,
  type KpiKey,
  type MapLayoutSetting,
  needsRowsOf,
  type NeedsRows,
  type NodesLayoutSetting,
  type OperationsConfig,
  type OutOfProductionSetting,
  type PartitionsLayoutSetting,
  type TilesColor,
  type TilesLook,
} from '../../config';
import type { VerdictColor } from '../../data/verdict';

// The draft is a flat record of the text of each field, under these names.
export const CLUSTER_NAME = 'clusterName';
export const PARTITIONS_LAYOUT = 'slurm.partitionsLayout';
export const CARDS_MAX = 'slurm.partitionsCardsMax';
export const OUT_OF_PRODUCTION = 'slurm.outOfProduction';
export const NODES_LAYOUT = 'slurm.nodesLayout';
export const ALERTS_GROUP = 'alerts.groupBy';
export const VERDICT_COLOR = 'hosts.verdictColor';
export const DOWN_RED_PERCENT = 'overview.downRedPercent';
export const DOWN_RED_RACK = 'overview.downRedRack';
export const TILES_LOOK = 'overview.tilesLook';
export const CPU_GPU_TILE = 'overview.cpuGpuTile';
export const TILES_COLOR = 'overview.tilesColor';
export const NEEDS_ROWS_FIELD = 'overview.needsRows';
export const MAP_LAYOUT = 'maps.layout';
export const HOSTS_MAX = 'maps.hostsMax';
export const MARKS_MAX = 'maps.marksMax';
export const CUSTOM_LINKS = 'customLinks';
export const linkField = (key: keyof Config['links']) => `links.${key}`;
export const kpiField = (key: KpiKey) => `kpis.${key}`;
export const operationsField = (key: keyof OperationsConfig) => `operations.${key}`;
export const sourceField = (key: SourceKey) => `sources.${key}`;

export const STYLE_PRESET = 'nodeMapStyle.preset';
export const styleField = (layer: Layer, state: string) =>
  `nodeMapStyle.${PUBLIC_LAYER[layer]}.${publicState(layer, state)}`;

const customLinkField = (index: number, part: 'name' | 'url') => `${CUSTOM_LINKS}.${index}.${part}`;

/**
 * The custom links as the draft's one text field, as typed: a name is trimmed when it is compared,
 * judged and saved, not while it is typed, so that it can hold a space.
 */
export const customLinksText = (links: readonly CustomLink[]) =>
  JSON.stringify(
    links.map(({ name, url, icon, operatorsOnly }) => ({
      name,
      url,
      icon: icon ?? 'link',
      operatorsOnly: operatorsOnly ?? false,
    }))
  );

/** The list the draft's text holds. The text is written by `customLinksText` only. */
export const parseCustomLinks = (text: string) => JSON.parse(text) as CustomLink[];

const trimmedCustomLinks = (text: string) =>
  customLinksText(
    parseCustomLinks(text).map((link) => ({
      ...link,
      name: link.name.trim(),
      url: link.url.trim(),
    }))
  );

const LINK_PREFIX = 'links.';
const SOURCE_PREFIX = 'sources.';
const KPI_PREFIX = 'kpis.';
const OPERATIONS_PREFIX = 'operations.';
const AMBER_AGE = operationsField('ageAmberMin');
const RED_AGE = operationsField('ageRedMin');
const STYLE_PREFIX = 'nodeMapStyle.';

export const isStyleField = (field: string) => field.startsWith(STYLE_PREFIX);

const LAYERS = Object.keys(LAYER_LABELS) as Layer[];

const lookText = (look: MarkStyle) => `${look.intent} ${look.fill} ${look.shape}`;

/** The style as the draft's text fields: the preset, then the look of every state. */
export function draftFromStyle(style: NodeMapStyle): Record<string, string> {
  const values: Record<string, string> = { [STYLE_PRESET]: style.preset };
  for (const layer of LAYERS) {
    for (const { id } of LAYER_STATES[layer]) {
      values[styleField(layer, id)] = lookText(lookOf(style, layer, id));
    }
  }
  return values;
}

/** The style the draft holds: its preset, and the states whose look differs from the preset's. */
export function styleFromDraft(draft: Record<string, string>): NodeMapStyle {
  const preset = PRESET_IDS.includes(draft[STYLE_PRESET] as PresetId)
    ? (draft[STYLE_PRESET] as PresetId)
    : 'bluebanquise';
  let style: NodeMapStyle = { preset, states: {} };
  for (const layer of LAYERS) {
    for (const { id } of LAYER_STATES[layer]) {
      const [intent, fill, shape] = (draft[styleField(layer, id)] ?? '').split(' ');
      // The draft is written by the editor only: a field that does not parse keeps the preset's look.
      const base = presetLook(preset, layer, id);
      style = withLook(style, layer, id, {
        intent: (intent || base.intent) as MarkStyle['intent'],
        fill: (fill || base.fill) as MarkStyle['fill'],
        shape: (shape || base.shape) as MarkStyle['shape'],
      });
    }
  }
  return style;
}

/**
 * An identical pair is an error on both of its fields once the style is being saved, whichever
 * field of it was edited: what is saved is the whole style, so a pair inherited from config.json
 * cannot go with it. While no style field changed the style is not written, and a pair from
 * config.json has its own warning and does not block saving the rest.
 */
function styleErrors(style: NodeMapStyle, styleChanged: boolean): Record<string, string> {
  const out: Record<string, string> = {};
  if (!styleChanged) return out;
  for (const layer of LAYERS) {
    for (const f of findings(style, layer).filter((x) => x.identical)) {
      out[styleField(layer, f.a)] = `Looks the same as ${stateLabel(layer, f.b)}`;
      out[styleField(layer, f.b)] = `Looks the same as ${stateLabel(layer, f.a)}`;
    }
  }
  return out;
}

const isUrlField = (field: string) =>
  field.startsWith(LINK_PREFIX) || field.startsWith(SOURCE_PREFIX);

// A URL or an expression is trimmed when it is applied. A limit is read as a number; the range of a
// threshold (Overview, cluster map, Operations) is the input's, only the amber-below-red rule is
// checked here.
const normalize = (field: string, text: string) =>
  field === CUSTOM_LINKS
    ? trimmedCustomLinks(text)
    : isUrlField(field) || field.startsWith(KPI_PREFIX)
      ? text.trim()
      : (field === CARDS_MAX && check(field, text) === null) ||
          field === DOWN_RED_PERCENT ||
          field === HOSTS_MAX ||
          field === MARKS_MAX ||
          field.startsWith(OPERATIONS_PREFIX)
        ? String(Number(text))
        : text;

function check(field: string, text: string): string | null {
  if (isUrlField(field)) return isHttpUrl(text.trim()) ? null : 'Enter an http or https URL';
  if (field.startsWith(KPI_PREFIX)) {
    if (toExpression(text) !== null) return null;
    return text.trim() === ''
      ? 'Enter an expression'
      : `Use an expression of at most ${KPI_EXPRESSION_MAX_LENGTH} characters`;
  }
  if (field === CLUSTER_NAME) return text.trim() === '' ? 'Enter a name' : null;
  if (field === CARDS_MAX) {
    return /^\d+$/.test(text) && Number(text) >= 1 && Number(text) <= 999
      ? null
      : 'Enter a whole number from 1 to 999';
  }
  return null;
}

/** One error per field of a row that breaks the rules, under the name `customLinks.<row>.<name|url>`. */
function customLinkErrors(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  parseCustomLinks(text).forEach(({ name, url }, index) => {
    if (!isCustomLinkName(name)) {
      out[customLinkField(index, 'name')] =
        name.trim() === '' ? 'Enter a name' : `Use at most ${CUSTOM_LINK_NAME_MAX} characters`;
    }
    if (!isHttpUrl(url.trim())) out[customLinkField(index, 'url')] = 'Enter an http or https URL';
  });
  return out;
}

function appliedValues(config: Config, sources: Record<SourceKey, string>) {
  const values: Record<string, string> = {
    [CLUSTER_NAME]: config.clusterName,
    [PARTITIONS_LAYOUT]: config.slurm.partitionsLayout,
    [CARDS_MAX]: String(config.slurm.partitionsCardsMax),
    [OUT_OF_PRODUCTION]: config.slurm.outOfProduction,
    [NODES_LAYOUT]: config.slurm.nodesLayout,
  };
  values[ALERTS_GROUP] = config.alerts.groupBy;
  values[VERDICT_COLOR] = config.hosts.verdictColor;
  values[DOWN_RED_PERCENT] = String(config.overview.downRedPercent);
  values[DOWN_RED_RACK] = String(config.overview.downRedRack);
  values[TILES_LOOK] = config.overview.tilesLook;
  values[CPU_GPU_TILE] = String(config.overview.cpuGpuTile);
  values[TILES_COLOR] = config.overview.tilesColor;
  values[NEEDS_ROWS_FIELD] = String(config.overview.needsRows);
  values[MAP_LAYOUT] = config.maps.layout;
  values[HOSTS_MAX] = String(config.maps.hostsMax);
  values[MARKS_MAX] = String(config.maps.marksMax);
  values[CUSTOM_LINKS] = trimmedCustomLinks(customLinksText(config.customLinks));
  for (const key of Object.keys(config.links) as (keyof Config['links'])[]) {
    values[linkField(key)] = config.links[key] ?? '';
  }
  for (const key of Object.keys(config.kpis) as KpiKey[]) {
    values[kpiField(key)] = config.kpis[key];
  }
  for (const key of Object.keys(config.operations) as (keyof OperationsConfig)[]) {
    values[operationsField(key)] = String(config.operations[key]);
  }
  for (const { key } of SOURCES) values[sourceField(key)] = sources[key];
  return { ...values, ...draftFromStyle(config.nodeMapStyle) };
}

/**
 * The admin configuration as a draft: the overrides of `bbui.config` (the cluster, Slurm, the alerts, the links,
 * the tile expressions, the cluster map, the thresholds of the Overview and of Operations) and the
 * data sources of `bbui.sources`, edited as text and applied together by `save`. A field the admin
 * has not touched follows what is applied, also when another tab saves; one typed in keeps its text.
 */
export function useConfigDraft() {
  const config = useConfig();
  const { overrides, setOverrides, clear } = useConfigOverrides();
  const [sources, setSources] = useState(loadSources);
  // Only the fields that differ from what was applied when they were typed.
  const [edits, setEdits] = useState<Record<string, string>>({});

  // Another tab saved the sources. The overrides follow through the provider.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'bbui.sources') setSources(loadSources());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const applied = useMemo(() => appliedValues(config, sources), [config, sources]);
  const draft = useMemo(() => ({ ...applied, ...edits }), [applied, edits]);

  // Only what was typed: a value from config.json is the deployer's choice, and the form's own
  // limits (999 cards, say) do not block saving the rest.
  const style = useMemo(() => styleFromDraft(draft), [draft]);
  // In the order of the draft's fields, so that the list does not depend on the order of the edits.
  const changed = Object.keys(applied).filter(
    (field) => field in edits && normalize(field, edits[field]) !== applied[field]
  );
  const styleChanged = changed.some((field) => field.startsWith(STYLE_PREFIX));
  const errors = useMemo(() => {
    const out: Record<string, string> = {};
    for (const [field, text] of Object.entries(edits)) {
      if (field === CUSTOM_LINKS) {
        Object.assign(out, customLinkErrors(text));
        continue;
      }
      const message = check(field, text);
      if (message !== null) out[field] = message;
    }
    // The amber age must stay below the red one, whichever of the two was typed. Both are read
    // from the draft: the one not edited is what is applied.
    const amber = toIntInRange(draft[AMBER_AGE], 1, Infinity);
    const red = toIntInRange(draft[RED_AGE], 1, Infinity);
    if (amber !== null && red !== null && amber >= red) {
      if (AMBER_AGE in edits && out[AMBER_AGE] === undefined) {
        out[AMBER_AGE] = 'Enter a number below the red age';
      }
      if (RED_AGE in edits && out[RED_AGE] === undefined) {
        out[RED_AGE] = 'Enter a number above the amber age';
      }
    }
    return { ...out, ...styleErrors(style, styleChanged) };
  }, [edits, draft, style, styleChanged]);

  const dirty = changed.length > 0;
  const valid = Object.keys(errors).length === 0;

  const set = (field: string, text: string) =>
    setEdits((current) => {
      const rest = { ...current };
      delete rest[field];
      return text === applied[field] ? rest : { ...rest, [field]: text };
    });

  /** Applies the draft. False when there was nothing to apply, or a field is in error. */
  const save = () => {
    if (!dirty || !valid) return false;
    let nextOverrides: ConfigOverrides = overrides;
    const nextSources = { ...sources };
    let overridesChanged = false;
    let sourcesChanged = false;
    for (const field of changed) {
      if (field.startsWith(STYLE_PREFIX)) continue;
      const value = normalize(field, edits[field]);
      if (field.startsWith(SOURCE_PREFIX)) {
        nextSources[field.slice(SOURCE_PREFIX.length) as SourceKey] = value;
        sourcesChanged = true;
        continue;
      }
      overridesChanged = true;
      if (field === CLUSTER_NAME) {
        nextOverrides = { ...nextOverrides, clusterName: value };
      } else if (field === PARTITIONS_LAYOUT) {
        nextOverrides = {
          ...nextOverrides,
          slurm: { ...nextOverrides.slurm, partitionsLayout: value as PartitionsLayoutSetting },
        };
      } else if (field === CARDS_MAX) {
        nextOverrides = {
          ...nextOverrides,
          slurm: { ...nextOverrides.slurm, partitionsCardsMax: Number(value) },
        };
      } else if (field === OUT_OF_PRODUCTION) {
        nextOverrides = {
          ...nextOverrides,
          slurm: { ...nextOverrides.slurm, outOfProduction: value as OutOfProductionSetting },
        };
      } else if (field === ALERTS_GROUP) {
        nextOverrides = {
          ...nextOverrides,
          alerts: { ...nextOverrides.alerts, groupBy: value as AlertsGroupBy },
        };
      } else if (field === NODES_LAYOUT) {
        nextOverrides = {
          ...nextOverrides,
          slurm: { ...nextOverrides.slurm, nodesLayout: value as NodesLayoutSetting },
        };
      } else if (field === CUSTOM_LINKS) {
        nextOverrides = { ...nextOverrides, customLinks: parseCustomLinks(value) };
      } else if (field === VERDICT_COLOR) {
        nextOverrides = {
          ...nextOverrides,
          hosts: { ...nextOverrides.hosts, verdictColor: value as VerdictColor },
        };
      } else if (field === DOWN_RED_PERCENT) {
        nextOverrides = {
          ...nextOverrides,
          overview: { ...nextOverrides.overview, downRedPercent: Number(value) },
        };
      } else if (field === DOWN_RED_RACK) {
        nextOverrides = {
          ...nextOverrides,
          overview: { ...nextOverrides.overview, downRedRack: value === 'true' },
        };
      } else if (field === TILES_LOOK) {
        nextOverrides = {
          ...nextOverrides,
          overview: { ...nextOverrides.overview, tilesLook: value as TilesLook },
        };
      } else if (field === CPU_GPU_TILE) {
        nextOverrides = {
          ...nextOverrides,
          overview: { ...nextOverrides.overview, cpuGpuTile: value === 'true' },
        };
      } else if (field === TILES_COLOR) {
        nextOverrides = {
          ...nextOverrides,
          overview: { ...nextOverrides.overview, tilesColor: value as TilesColor },
        };
      } else if (field === NEEDS_ROWS_FIELD) {
        nextOverrides = {
          ...nextOverrides,
          overview: { ...nextOverrides.overview, needsRows: needsRowsOf(value as `${NeedsRows}`) },
        };
      } else if (field === MAP_LAYOUT) {
        nextOverrides = {
          ...nextOverrides,
          maps: { ...nextOverrides.maps, layout: value as MapLayoutSetting },
        };
      } else if (field === HOSTS_MAX) {
        nextOverrides = {
          ...nextOverrides,
          maps: { ...nextOverrides.maps, hostsMax: Number(value) },
        };
      } else if (field === MARKS_MAX) {
        nextOverrides = {
          ...nextOverrides,
          maps: { ...nextOverrides.maps, marksMax: Number(value) },
        };
      } else if (field.startsWith(OPERATIONS_PREFIX)) {
        nextOverrides = {
          ...nextOverrides,
          operations: {
            ...nextOverrides.operations,
            [field.slice(OPERATIONS_PREFIX.length)]: Number(value),
          },
        };
      } else if (field.startsWith(KPI_PREFIX)) {
        nextOverrides = {
          ...nextOverrides,
          kpis: { ...nextOverrides.kpis, [field.slice(KPI_PREFIX.length)]: value },
        };
      } else {
        nextOverrides = {
          ...nextOverrides,
          links: { ...nextOverrides.links, [field.slice(LINK_PREFIX.length)]: value },
        };
      }
    }
    // The style is one value: what is saved is the whole style, the preset and its edits.
    if (styleChanged) {
      nextOverrides = { ...nextOverrides, nodeMapStyle: style };
      overridesChanged = true;
    }
    if (overridesChanged) setOverrides(nextOverrides);
    if (sourcesChanged) {
      saveSources(nextSources);
      setSources(nextSources);
    }
    setEdits({});
    return true;
  };

  const discard = () => setEdits({});

  // The overrides go, and so do the edits to them. The sources are not part of config.json: they
  // stay, with what was typed in them.
  const backToDeployed = () => {
    clear();
    setEdits((current) =>
      Object.fromEntries(
        Object.entries(current).filter(([field]) => field.startsWith(SOURCE_PREFIX))
      )
    );
  };

  return { draft, style, set, errors, changed, dirty, save, discard, backToDeployed };
}
