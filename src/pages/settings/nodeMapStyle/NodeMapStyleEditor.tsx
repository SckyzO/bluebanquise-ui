import {
  AlertBanner,
  Button,
  ConfirmationModal,
  FormRow,
  IconButton,
  MarkStylePicker,
  OptionPicker,
  Select,
  SegmentedControl,
} from '@sckyzo/cosmos-react';
import { RotateCcw, TriangleAlert } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { LAYER_LABELS, LAYER_STATES, stateLabel, type Layer } from '../../../components/mapLayers';
import {
  editedCount,
  findings,
  lookOf,
  lookWords,
  presetLook,
  PRESET_IDS,
  PRESETS,
  resetLayer,
  sameLook,
  withLook,
  type Finding,
  type NodeMapStyle,
  type PresetId,
} from '../../../components/nodeMapStyle';
import { StateMark } from '../../../components/StateMark';
import { NodeMapStylePreview } from './NodeMapStylePreview';
import { STATE_MEANINGS } from './stateMeanings';

const LAYERS = Object.keys(LAYER_LABELS) as Layer[];

const colorWord = (style: NodeMapStyle, layer: Layer, state: string) =>
  lookWords(lookOf(style, layer, state))
    .split(',')[0]
    .toLowerCase();

const stateNames = (fs: Finding[]) =>
  fs.map((f) => `${stateLabel(f.layer, f.a)} and ${stateLabel(f.layer, f.b)}`).join('; ');

/** The pairs of a layer told by color alone, in one sentence: its bold lead, then the rest. */
function aloneSentence(style: NodeMapStyle, fs: Finding[]): { lead: string; rest: string } {
  const colors = fs
    .map((f) => `${colorWord(style, f.layer, f.a)} and ${colorWord(style, f.layer, f.b)}`)
    .join('; ');
  const alike = fs.some((f) => f.alike)
    ? ' These colors also look alike for many people with a color deficiency.'
    : '';
  return {
    lead: `${stateNames(fs)} differ by color alone`,
    rest: ` (${colors}, same fill and shape). Someone who does not see colors well tells them apart only in the tooltip. Give one of them another fill or shape.${alike}`,
  };
}

/** The identical pairs of a layer, in one sentence. */
function sameSentence(style: NodeMapStyle, fs: Finding[]): { lead: string; rest: string } {
  const words = fs.map((f) => lookWords(lookOf(style, f.layer, f.a))).join('; ');
  return {
    lead: `${stateNames(fs)} look the same`,
    rest: ` (${words}). Nobody can tell them apart on the map. Change one of them to save.`,
  };
}

function Sentence({ lead, rest }: { lead: string; rest: string }) {
  return (
    <>
      <strong>{lead}</strong>
      {rest}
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

// Six Slurm states in two rows of three: the card's preview area is 40 px square.
const PREVIEW_IDS = ['idle', 'mix', 'alloc', 'drain', 'down', 'unknown'];
const PREVIEW_STATES = LAYER_STATES.slurm.filter((s) => PREVIEW_IDS.includes(s.id));

function PresetPreview({ preset }: { preset: PresetId }) {
  return (
    <span className="grid grid-cols-3 gap-0.5">
      {PREVIEW_STATES.map((s) => (
        <StateMark key={s.id} look={presetLook(preset, 'slurm', s.id)} />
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
  // change: the region stays mounted, and its banners give up their own `alert` role. This leans on
  // AlertBanner's role being a constant prop in Cosmos 0.14.0, so React never sets it back; a new
  // version that sets it again breaks the tests that assert no `alert`. Row in docs/cosmos-ports.md.
  const region = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    region.current?.querySelectorAll('[role="alert"]').forEach((el) => el.removeAttribute('role'));
  });

  // A reset removes the button that was pressed: the focus goes to what stays, not to the page.
  const pickers = useRef(new Map<string, HTMLButtonElement>());
  const layerControl = useRef<HTMLButtonElement>(null);
  const layerSelect = useRef<HTMLSelectElement>(null);
  const resetAll = () => {
    onChange({ preset: value.preset, states: {} });
    document
      .getElementById(`${idPrefix}-preset`)
      ?.querySelector<HTMLElement>('[role="radio"][tabindex="0"]')
      ?.focus();
  };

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
            <Button variant="ghost" size="sm" onClick={resetAll}>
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

      {/* Five layers do not fit a phone's width as a segmented control: a menu there. */}
      <div className="sm:hidden">
        <Select
          ref={layerSelect}
          aria-label="Layer menu"
          options={LAYERS.map((l) => ({
            value: l,
            label: all[l].length > 0 ? `${LAYER_LABELS[l]} (warning)` : LAYER_LABELS[l],
          }))}
          value={layer}
          onChange={(e) => setLayer(e.target.value as Layer)}
        />
      </div>
      <div className="hidden sm:block">
        <SegmentedControl
          id={`${idPrefix}-layer`}
          aria-label="Layer"
          value={layer}
          onChange={setLayer}
          ref={layerControl}
          options={LAYERS.map((l) => ({
            value: l,
            label: LAYER_LABELS[l],
            badge:
              all[l].length > 0 ? (
                <TriangleAlert aria-label="Warning" role="img" className="size-3.5" />
              ) : undefined,
          }))}
        />
      </div>

      <div className="@container">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6 @5xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
          <div className="flex min-w-0 flex-col gap-3">
            <div ref={region} role="status" className="flex flex-col gap-2 empty:hidden">
              {alone.length > 0 && (
                <AlertBanner intent="warning">
                  <Sentence {...aloneSentence(value, alone)} />
                </AlertBanner>
              )}
              {same.length > 0 && (
                <AlertBanner intent="danger">
                  <Sentence {...sameSentence(value, same)} />
                </AlertBanner>
              )}
            </div>

            <div className="divide-y divide-(--color-border) [&>*]:py-3 [&>:first-child]:pt-0 [&>:last-child]:pb-0">
              {LAYER_STATES[layer].map((s) => {
                const look = lookOf(value, layer, s.id);
                const preset = presetLook(value.preset, layer, s.id);
                const isEdited = !sameLook(look, preset);
                const warning = rowWarning(layer, s.id, list);
                const warnId = `${idPrefix}-warn-${layer}-${s.id}`;
                return (
                  <div key={s.id} className="flex items-start gap-2">
                    <span className="mt-0.5 w-4 shrink-0 text-amber-700 dark:text-amber-400">
                      {warning && (
                        <>
                          <TriangleAlert aria-hidden="true" className="size-4" />
                          <span id={warnId} className="sr-only">
                            {warning}
                          </span>
                        </>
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
                            aria-describedby={
                              warning ? `${descriptionId} ${warnId}` : descriptionId
                            }
                            ref={(el) => {
                              if (el) pickers.current.set(`${layer}.${s.id}`, el);
                              else pickers.current.delete(`${layer}.${s.id}`);
                            }}
                            value={look}
                            onChange={(next) => onChange(withLook(value, layer, s.id, next))}
                          />
                          {isEdited && (
                            <IconButton
                              aria-label={`Reset ${s.label} to the preset`}
                              onClick={() => {
                                onChange(withLook(value, layer, s.id, preset));
                                pickers.current.get(`${layer}.${s.id}`)?.focus();
                              }}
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
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    onChange(resetLayer(value, layer));
                    // One of the two controls is hidden, by width: the one that takes the focus is shown.
                    layerControl.current?.focus();
                    if (document.activeElement !== layerControl.current)
                      layerSelect.current?.focus();
                  }}
                >
                  {`Reset ${LAYER_LABELS[layer]} to the preset`}
                </Button>
              </div>
            )}
            {layer === 'fed' && (
              <p className="text-sm text-(--color-text-muted)">
                The red dot of an error under maintenance stays as it is: it sits on top of any
                state.
              </p>
            )}
          </div>

          <NodeMapStylePreview style={value} layer={layer} />
        </div>
      </div>
    </div>
  );
}
