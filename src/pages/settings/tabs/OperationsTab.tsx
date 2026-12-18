import { FormRow, NumberInput } from '@sckyzo/cosmos-react';
import { useState, type FocusEvent, type Ref } from 'react';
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
        description="How the Operations page groups the nodes that share a cause"
        headingRef={headingRef}
      >
        <Thresholds list={GROUPING} fields={fields} />
      </SettingsSection>
      <SettingsSection
        id="ages"
        title="Age colours"
        description="When the age of an item turns amber, then red, and when it is flagged for no update"
      >
        <Thresholds list={AGES} fields={fields} />
      </SettingsSection>
    </>
  );
}

function Thresholds({ list, fields }: { list: Threshold[]; fields: SettingsFields }) {
  const { draft, errors, edit } = fields;
  // NumberInput keeps the text typed while it stays the value it passed: "5.4" in a field at 5
  // passes 5.4, rounded to the 5 already there, and would still read 5.4 once left. Drawing the
  // field again then shows what the draft holds.
  const [redraws, setRedraws] = useState<Partial<Record<string, number>>>({});
  const onBlur = (field: string) => (event: FocusEvent<HTMLDivElement>) => {
    if (!(event.target instanceof HTMLInputElement)) return;
    const typed = parseFloat(event.target.value);
    if (Number.isFinite(typed) && !Number.isInteger(typed)) {
      setRedraws((current) => ({ ...current, [field]: (current[field] ?? 0) + 1 }));
    }
  };
  return (
    <>
      {list.map(({ key, label, rule }) => {
        const field = operationsField(key);
        const { min, max } = OPERATIONS_RANGES[key];
        const range = `From ${min} to ${max} ${key === PERCENT ? 'percent of the rack' : 'minutes'}`;
        const description = errors[field] ?? (rule === undefined ? range : `${range}, ${rule}`);
        return (
          <FormRow key={key} label={label} description={description}>
            <div onBlur={onBlur(field)}>
              <NumberInput
                key={redraws[field] ?? 0}
                id={inputId(field)}
                value={Number(draft[field])}
                min={min}
                max={max}
                unit={key === PERCENT ? '%' : 'min'}
                controlWidth="w-44"
                error={errors[field] !== undefined}
                onChange={(v) => edit(field, String(Math.round(v)))}
              />
            </div>
          </FormRow>
        );
      })}
    </>
  );
}
