import {
  AlertBanner,
  Button,
  ConfirmationModal,
  FormRow,
  IconButton,
  MarkStylePicker,
  OptionPicker,
  SegmentedControl,
} from '@sckyzo/cosmos-react';
import { RotateCcw, TriangleAlert } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { LAYER_LABELS, LAYER_STATES, type Layer } from '../../../components/mapLayers';
import {
  editedCount,
  findings,
  lookOf,
  lookWords,
  presetLook,
  PRESET_IDS,
  PRESETS,
  resetLayer,
  withLook,
  type Finding,
  type NodeMapStyle,
  type PresetId,
} from '../../../components/nodeMapStyle';
import { StateMark } from '../../../components/StateMark';
import { NodeMapStylePreview } from './NodeMapStylePreview';
import { STATE_MEANINGS } from './stateMeanings';

const LAYERS = Object.keys(LAYER_LABELS) as Layer[];
const stateLabel = (layer: Layer, id: string) =>
  LAYER_STATES[layer].find((s) => s.id === id)?.label ?? id;

/** An identical pair on any layer: the style cannot be saved. */
// The editor and the rule it enforces stay together, as the task's interface asks.
// eslint-disable-next-line react-refresh/only-export-components
export function blocksSave(style: NodeMapStyle): boolean {
  return LAYERS.some((layer) => findings(style, layer).some((f) => f.identical));
}

const colorWord = (style: NodeMapStyle, layer: Layer, state: string) =>
  lookWords(lookOf(style, layer, state))
    .split(',')[0]
    .toLowerCase();

function aloneSentence(style: NodeMapStyle, f: Finding): string {
  const a = stateLabel(f.layer, f.a);
  const b = stateLabel(f.layer, f.b);
  const colors = `${colorWord(style, f.layer, f.a)} and ${colorWord(style, f.layer, f.b)}`;
  return `${a} and ${b} differ by color alone (${colors}, same fill and shape). Someone who does not see colors well tells them apart only in the tooltip. Give one of them another fill or shape.${f.alike ? ' These colors also look alike for many people with a color deficiency.' : ''}`;
}

/** The first words of a sentence are the bold lead: "Mixed and Allocated differ by color alone". */
function Lead({ sentence, lead }: { sentence: string; lead: string }) {
  return (
    <>
      <strong>{lead}</strong>
      {sentence.slice(lead.length)}
    </>
  );
}

function rowWarning(layer: Layer, state: string, list: Finding[]): string | undefined {
  const mine = list.filter((f) => f.a === state || f.b === state);
  if (mine.length === 0) return undefined;
  return `Warning: ${mine
    .map(
      (f) =>
        `${stateLabel(layer, f.a)} and ${stateLabel(layer, f.b)} ${f.identical ? 'look the same' : 'differ by color alone'}`
    )
    .join('; ')}`;
}

function PresetPreview({ preset }: { preset: PresetId }) {
  return (
    <span className="flex flex-col gap-1.5 p-2">
      {(['slurm', 'sup'] as const).map((layer) => (
        <span key={layer} className="flex flex-wrap gap-1">
          {LAYER_STATES[layer].map((s) => (
            <StateMark key={s.id} look={presetLook(preset, layer, s.id)} />
          ))}
        </span>
      ))}
    </span>
  );
}

const plural = (n: number) => `${n} ${n === 1 ? 'state' : 'states'}`;

/**
 * The node map style, edited: a preset, then one look per state of each layer, with a preview of
 * the layer beside. It holds no draft: the host owns the value and saves it.
 */
export function NodeMapStyleEditor({
  value,
  onChange,
  idPrefix,
}: {
  value: NodeMapStyle;
  onChange: (next: NodeMapStyle) => void;
  idPrefix: string;
}) {
  const [layer, setLayer] = useState<Layer>('slurm');
  const [pending, setPending] = useState<PresetId | null>(null);
  const edited = editedCount(value);
  const layerEdited = editedCount(value, layer);
  const all = useMemo(
    () =>
      Object.fromEntries(LAYERS.map((l) => [l, findings(value, l)])) as Record<Layer, Finding[]>,
    [value]
  );
  const list = all[layer];
  const alone = list.filter((f) => !f.identical);
  const same = list.filter((f) => f.identical);

  // The banners are a polite status read when they appear, not Cosmos's assertive alert on every
  // change: the region stays mounted, and its banners give up their own `alert` role.
  const region = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    region.current?.querySelectorAll('[role="alert"]').forEach((el) => el.removeAttribute('role'));
  });

  const choose = (id: string) => {
    if (id === value.preset) return;
    if (edited === 0) onChange({ preset: id as PresetId, states: {} });
    else setPending(id as PresetId);
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <OptionPicker
          id={`${idPrefix}-preset`}
          aria-label="Preset"
          cols={2}
          value={value.preset}
          onChange={choose}
          options={PRESET_IDS.map((id) => ({
            id,
            label: PRESETS[id].label,
            desc: PRESETS[id].description,
            preview: <PresetPreview preset={id} />,
          }))}
        />
        {edited > 0 && (
          <div className="flex items-center gap-2 text-sm text-(--color-text-muted)">
            <span>{`Edited: ${plural(edited)}`}</span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onChange({ preset: value.preset, states: {} })}
            >
              Reset all
            </Button>
          </div>
        )}
      </div>

      <ConfirmationModal
        open={pending !== null}
        title={pending ? `Switch to ${PRESETS[pending].label}?` : ''}
        message={`Your ${edited} edited ${edited === 1 ? 'state goes' : 'states go'} back to its styles. Nothing is saved until you press Save.`}
        hideSave
        labels={{ stay: `Keep ${PRESETS[value.preset].label}`, discard: 'Switch' }}
        onClose={() => setPending(null)}
        onDiscard={() => {
          if (pending) onChange({ preset: pending, states: {} });
          setPending(null);
        }}
      />

      <SegmentedControl
        id={`${idPrefix}-layer`}
        aria-label="Layer"
        value={layer}
        onChange={setLayer}
        options={LAYERS.map((l) => ({
          value: l,
          label: LAYER_LABELS[l],
          badge:
            all[l].length > 0 ? (
              <TriangleAlert aria-label="Warning" role="img" className="size-3.5" />
            ) : undefined,
        }))}
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <div className="flex min-w-0 flex-col gap-3">
          <div ref={region} role="status" className="flex flex-col gap-2 empty:hidden">
            {alone.length > 0 && (
              <AlertBanner intent="warning">
                {alone.map((f, i) => {
                  const lead = `${stateLabel(layer, f.a)} and ${stateLabel(layer, f.b)} differ by color alone`;
                  return (
                    <span key={`${f.a}-${f.b}`}>
                      {i > 0 && '; '}
                      <Lead lead={lead} sentence={aloneSentence(value, f)} />
                    </span>
                  );
                })}
              </AlertBanner>
            )}
            {same.length > 0 && (
              <AlertBanner intent="danger">
                {same.map((f, i) => {
                  const lead = `${stateLabel(layer, f.a)} and ${stateLabel(layer, f.b)} look the same`;
                  const words = lookWords(lookOf(value, layer, f.a));
                  return (
                    <span key={`${f.a}-${f.b}`}>
                      {i > 0 && '; '}
                      <Lead
                        lead={lead}
                        sentence={`${lead} (${words}). Nobody can tell them apart on the map. Change one of them to save.`}
                      />
                    </span>
                  );
                })}
              </AlertBanner>
            )}
          </div>

          <div className="divide-y divide-(--color-border) [&>*]:py-3 [&>:first-child]:pt-0 [&>:last-child]:pb-0">
            {LAYER_STATES[layer].map((s) => {
              const look = lookOf(value, layer, s.id);
              const preset = presetLook(value.preset, layer, s.id);
              const isEdited =
                look.intent !== preset.intent ||
                look.fill !== preset.fill ||
                look.shape !== preset.shape;
              const warning = rowWarning(layer, s.id, list);
              return (
                <div key={s.id} className="flex items-start gap-2">
                  <span className="mt-0.5 w-4 shrink-0 text-amber-700 dark:text-amber-400">
                    {warning && (
                      <TriangleAlert aria-label={warning} role="img" className="size-4" />
                    )}
                  </span>
                  <FormRow
                    className="min-w-0 flex-1"
                    label={s.label}
                    description={
                      isEdited
                        ? `Edited · preset: ${lookWords(preset)}`
                        : STATE_MEANINGS[layer][s.id]
                    }
                  >
                    {({ labelId, descriptionId }) => (
                      <div className="flex items-center gap-1">
                        <MarkStylePicker
                          aria-labelledby={labelId}
                          aria-describedby={descriptionId}
                          value={look}
                          onChange={(next) => onChange(withLook(value, layer, s.id, next))}
                        />
                        {isEdited && (
                          <IconButton
                            aria-label={`Reset ${s.label} to the preset`}
                            onClick={() => onChange(withLook(value, layer, s.id, preset))}
                          >
                            <RotateCcw />
                          </IconButton>
                        )}
                      </div>
                    )}
                  </FormRow>
                </div>
              );
            })}
          </div>

          {layerEdited > 0 && (
            <div>
              <Button variant="ghost" size="sm" onClick={() => onChange(resetLayer(value, layer))}>
                {`Reset ${LAYER_LABELS[layer]} to the preset`}
              </Button>
            </div>
          )}
          {layer === 'fed' && (
            <p className="text-sm text-(--color-text-muted)">
              The red dot of an error under maintenance stays as it is: it sits on top of any state.
            </p>
          )}
        </div>

        <NodeMapStylePreview style={value} layer={layer} />
      </div>
    </div>
  );
}
