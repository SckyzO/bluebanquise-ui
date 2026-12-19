import { FormRow, NumberInput } from '@sckyzo/cosmos-react';
import type { Ref } from 'react';
import { OPERATIONS_RANGES, type OperationsConfig } from '../../../config';
import type { SettingsFields } from '../fields';
import { SettingsSection } from '../SettingsSection';
import { operationsField } from '../useConfigDraft';
import { inputId } from '../useSaveSession';

// `rule`: what the range alone does not say.
type Threshold = { key: keyof OperationsConfig; label: string; rule?: string };

const GROUPING: Threshold[] = [
  { key: 'stormWindowMin', label: 'Group the same cause within' },
  { key: 'stormRackPercent', label: 'Name a group by its rack past' },
];

const AGES: Threshold[] = [
  { key: 'ageAmberMin', label: 'Age turns amber at', rule: 'below the red age' },
  { key: 'ageRedMin', label: 'Age turns red at' },
  { key: 'noUpdateMin', label: 'No update after' },
];

const PERCENT: keyof OperationsConfig = 'stormRackPercent';

/** The thresholds of the Operations page, in two cards: how it groups, and when an age changes colour. */
export function OperationsTab({
  fields,
  headingRef,
}: {
  fields: SettingsFields;
  headingRef: Ref<HTMLHeadingElement>;
}) {
  return (
    <>
      <SettingsSection
        id="grouping"
        title="Grouping"
        description="How the Operations page gathers the alerts of one cause"
        headingRef={headingRef}
      >
        <Thresholds list={GROUPING} fields={fields} />
      </SettingsSection>
      <SettingsSection
        id="ages"
        title="Age colours"
        description="When an open item turns amber, then red, and when it counts as stale"
      >
        <Thresholds list={AGES} fields={fields} />
      </SettingsSection>
    </>
  );
}

function Thresholds({ list, fields }: { list: Threshold[]; fields: SettingsFields }) {
  const { draft, errors, edit } = fields;
  return (
    <>
      {list.map(({ key, label, rule }) => {
        const field = operationsField(key);
        const { min, max } = OPERATIONS_RANGES[key];
        const range = `From ${min} to ${max} ${key === PERCENT ? 'percent of the rack' : 'minutes'}`;
        const description = errors[field] ?? (rule === undefined ? range : `${range}, ${rule}`);
        return (
          <FormRow key={key} label={label} description={description}>
            <NumberInput
              id={inputId(field)}
              value={Number(draft[field])}
              min={min}
              max={max}
              integer
              unit={key === PERCENT ? '%' : 'min'}
              controlWidth="w-44"
              error={errors[field] !== undefined}
              onChange={(v) => edit(field, String(v))}
            />
          </FormRow>
        );
      })}
    </>
  );
}
