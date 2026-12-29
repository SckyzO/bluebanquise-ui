import { FormRow, NumberInput, SegmentedControl } from '@sckyzo/cosmos-react';
import type { Ref } from 'react';
import { DOWN_RED_RANGE, type PartitionsLayoutSetting } from '../../../config';
import type { VerdictColor } from '../../../data/verdict';
import type { SettingsFields } from '../fields';
import { LAYOUTS, OVERVIEW, VERDICT_COLOR_OPTIONS, YES_NO } from '../labels';
import { SettingsSection } from '../SettingsSection';
import {
  CARDS_MAX,
  DOWN_RED_PERCENT,
  DOWN_RED_RACK,
  PARTITIONS_LAYOUT,
  VERDICT_COLOR,
} from '../useConfigDraft';
import { inputId } from '../useSaveSession';

const VERDICT_COLOR_DESCRIPTION =
  'By risk: red while the node still takes jobs, or a critical alert fires and nobody is on it; amber otherwise';

const CARDS_DESCRIPTION = 'With Auto, the most partitions shown as cards. More than that, a table.';

const { min, max } = DOWN_RED_RANGE;

/** How the Overview, the Slurm page and the host page lay out and colour what they show. */
export function PagesTab({
  fields,
  headingRef,
}: {
  fields: SettingsFields;
  headingRef: Ref<HTMLHeadingElement>;
}) {
  const { draft, edit, pick, text } = fields;
  return (
    <>
      <SettingsSection
        id="overview"
        title="Overview"
        description="When the compute nodes that are down turn their tile red"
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
          <SegmentedControl
            options={YES_NO}
            value={draft[DOWN_RED_RACK] as 'true' | 'false'}
            onChange={(value) => pick(DOWN_RED_RACK, value)}
          />
        </FormRow>
      </SettingsSection>
      <SettingsSection
        id="slurm"
        title="Slurm"
        description="How the partitions of the Slurm page are laid out"
      >
        <FormRow label="Partitions layout">
          <SegmentedControl
            options={LAYOUTS}
            value={draft[PARTITIONS_LAYOUT] as PartitionsLayoutSetting}
            onChange={(layout) => pick(PARTITIONS_LAYOUT, layout)}
          />
        </FormRow>
        <FormRow label="Cards limit" description={CARDS_DESCRIPTION}>
          {text(CARDS_MAX)}
        </FormRow>
      </SettingsSection>
      <SettingsSection
        id="host-page"
        title="Host page"
        description="How the host page says whether a host is in production"
      >
        <FormRow label="Verdict colour out of production" description={VERDICT_COLOR_DESCRIPTION}>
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
