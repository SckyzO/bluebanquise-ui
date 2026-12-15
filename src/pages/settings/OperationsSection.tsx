import { FormRow } from '@sckyzo/cosmos-react';
import type { ReactNode } from 'react';
import { OPERATIONS_RANGES, type OperationsConfig } from '../../config';
import { operationsField } from './useConfigDraft';

const FIELDS: { key: keyof OperationsConfig; label: string }[] = [
  { key: 'stormWindowMin', label: 'Group the same cause within (minutes)' },
  { key: 'stormRackPercent', label: 'Name a group by its rack past (percent of the rack)' },
  { key: 'ageAmberMin', label: 'Age turns amber at (minutes)' },
  { key: 'ageRedMin', label: 'Age turns red at (minutes)' },
  { key: 'noUpdateMin', label: 'No update after (minutes)' },
];

/** The thresholds of the Operations page, as rows of the form: `text` renders one field. */
export function OperationsSection({
  text,
}: {
  text: (field: string, label: string, description?: string) => ReactNode;
}) {
  return (
    <>
      {FIELDS.map(({ key, label }) => {
        const { min, max } = OPERATIONS_RANGES[key];
        const description = `A whole number from ${min} to ${max}`;
        return (
          <FormRow key={key} label={label} description={description}>
            {text(operationsField(key), label, description)}
          </FormRow>
        );
      })}
    </>
  );
}
