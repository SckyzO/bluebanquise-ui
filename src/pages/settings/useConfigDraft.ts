import { useEffect, useMemo, useState } from 'react';
import type { ConfigOverrides } from '../../app/configOverrides';
import { useConfigOverrides } from '../../app/configOverridesContext';
import { SOURCES, loadSources, saveSources, type SourceKey } from '../../app/sources';
import {
  KPI_EXPRESSION_MAX_LENGTH,
  OPERATIONS_RANGES,
  isHttpUrl,
  toExpression,
  toIntInRange,
  useConfig,
  type Config,
  type KpiKey,
  type OperationsConfig,
  type PartitionsLayoutSetting,
} from '../../config';

// The draft is a flat record of the text of each field, under these names.
export const CLUSTER_NAME = 'clusterName';
export const PARTITIONS_LAYOUT = 'slurm.partitionsLayout';
export const CARDS_MAX = 'slurm.partitionsCardsMax';
export const linkField = (key: keyof Config['links']) => `links.${key}`;
export const kpiField = (key: KpiKey) => `kpis.${key}`;
export const operationsField = (key: keyof OperationsConfig) => `operations.${key}`;
export const sourceField = (key: SourceKey) => `sources.${key}`;

const LINK_PREFIX = 'links.';
const SOURCE_PREFIX = 'sources.';
const KPI_PREFIX = 'kpis.';
const OPERATIONS_PREFIX = 'operations.';
const AMBER_AGE = operationsField('ageAmberMin');
const RED_AGE = operationsField('ageRedMin');

const isUrlField = (field: string) =>
  field.startsWith(LINK_PREFIX) || field.startsWith(SOURCE_PREFIX);

// The range of an Operations field, from its name.
const operationsRange = (field: string) =>
  OPERATIONS_RANGES[field.slice(OPERATIONS_PREFIX.length) as keyof OperationsConfig];

// A URL or an expression is trimmed when it is applied. A limit is read as a number.
const normalize = (field: string, text: string) =>
  isUrlField(field) || field.startsWith(KPI_PREFIX)
    ? text.trim()
    : (field === CARDS_MAX || field.startsWith(OPERATIONS_PREFIX)) && check(field, text) === null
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
  if (field.startsWith(OPERATIONS_PREFIX)) {
    const { min, max } = operationsRange(field);
    return toIntInRange(text, min, max) === null
      ? `Enter a whole number from ${min} to ${max}`
      : null;
  }
  return null;
}

function appliedValues(config: Config, sources: Record<SourceKey, string>) {
  const values: Record<string, string> = {
    [CLUSTER_NAME]: config.clusterName,
    [PARTITIONS_LAYOUT]: config.slurm.partitionsLayout,
    [CARDS_MAX]: String(config.slurm.partitionsCardsMax),
  };
  for (const key of Object.keys(config.links) as (keyof Config['links'])[]) {
    values[linkField(key)] = config.links[key];
  }
  for (const key of Object.keys(config.kpis) as KpiKey[]) {
    values[kpiField(key)] = config.kpis[key];
  }
  for (const key of Object.keys(config.operations) as (keyof OperationsConfig)[]) {
    values[operationsField(key)] = String(config.operations[key]);
  }
  for (const { key } of SOURCES) values[sourceField(key)] = sources[key];
  return values;
}

/**
 * The admin configuration as a draft: the cluster, Slurm, link, tile expression and Operations threshold overrides of
 * `bbui.config` and the data sources of `bbui.sources`, edited as text and applied together by `save`. A field the
 * admin has not touched follows what is applied, also when another tab saves; one typed in
 * keeps its text.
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
  const errors = useMemo(() => {
    const out: Record<string, string> = {};
    for (const [field, text] of Object.entries(edits)) {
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
    return out;
  }, [edits, draft]);

  const changed = Object.keys(edits).filter(
    (field) => normalize(field, edits[field]) !== applied[field]
  );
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

  return { draft, set, errors, dirty, save, discard, backToDeployed };
}
