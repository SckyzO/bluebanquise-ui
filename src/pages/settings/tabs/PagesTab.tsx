import { FormRow, SegmentedControl } from '@sckyzo/cosmos-react';
import type { Ref } from 'react';
import type { PartitionsLayoutSetting } from '../../../config';
import type { VerdictColor } from '../../../data/verdict';
import type { SettingsFields } from '../fields';
import { SettingsSection } from '../SettingsSection';
import { CARDS_MAX, PARTITIONS_LAYOUT, VERDICT_COLOR } from '../useConfigDraft';

const LAYOUTS: { value: PartitionsLayoutSetting; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'cards', label: 'Cards' },
  { value: 'table', label: 'Table' },
];

const VERDICT_COLOR_OPTIONS: { value: VerdictColor; label: string }[] = [
  { value: 'risk', label: 'By risk' },
  { value: 'amber', label: 'Always amber' },
  { value: 'worst', label: 'Worst system' },
];

const VERDICT_COLOR_DESCRIPTION =
  'By risk: red while the node still takes jobs, or a critical alert fires and nobody is on it; amber otherwise';

const CARDS_DESCRIPTION = 'With Auto, the most partitions shown as cards. More than that, a table.';

/** How the Slurm page and the host page lay out and colour what they show. */
export function PagesTab({
  fields,
  headingRef,
}: {
  fields: SettingsFields;
  headingRef: Ref<HTMLHeadingElement>;
}) {
  const { draft, pick, text } = fields;
  return (
    <>
      <SettingsSection
        id="slurm"
        title="Slurm"
        description="How the partitions of the Slurm page are laid out"
        headingRef={headingRef}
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
