import { FormRow, NumberInput } from '@sckyzo/cosmos-react';
import type { Ref } from 'react';
import { OPERATIONS_RANGES } from '../../../config';
import type { SettingsFields } from '../fields';
import { AGES, GROUPING, type Threshold } from '../labels';
import { SettingsSection } from '../SettingsSection';
import { operationsField } from '../useConfigDraft';
import { inputId } from '../useSaveSession';

/** The thresholds of the Operations page, in two cards: how it groups, and when an age changes color. */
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
        help="grouping"
        description="When alerts are one line, and when a rack counts as whole, on every page"
        headingRef={headingRef}
      >
        <Thresholds list={GROUPING} fields={fields} />
      </SettingsSection>
      <SettingsSection
        id="ages"
        title="Age colors"
        help="ages"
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
      {list.map(({ key, label, unit, rule }) => {
        const field = operationsField(key);
        const { min, max } = OPERATIONS_RANGES[key];
        const range = `From ${min} to ${max} ${unit === '%' ? 'percent of the rack' : 'minutes'}`;
        const description = errors[field] ?? (rule === undefined ? range : `${range}, ${rule}`);
        return (
          <FormRow key={key} label={label} description={description}>
            <NumberInput
              id={inputId(field)}
              value={Number(draft[field])}
              min={min}
              max={max}
              integer
              unit={unit}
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
