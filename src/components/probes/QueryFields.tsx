import { Button, Input, Select } from '@sckyzo/cosmos-react';
import type { KeyboardEvent } from 'react';
import { GPU_SERIES, NODE_TEMPERATURE } from '../../data/promql';
import type { FieldErrors, QueryForm } from './form';
import { StepTitle } from './StepTitle';

const SIDES: { value: QueryForm['side']; label: string }[] = [
  { value: 'above', label: 'above' },
  { value: 'below', label: 'below' },
];

// Neither is about load or memory use, which jobs push up on a node that is well.
const EXAMPLES: { label: string; form: QueryForm }[] = [
  {
    label: 'GPU memory temperature',
    form: {
      name: 'gpu_memory_temperature',
      query: `max by (host) (${GPU_SERIES.gpuMemoryTemperature.name})`,
      side: 'above',
      threshold: '95',
    },
  },
  {
    label: 'Node temperature',
    form: { name: 'node_temperature', query: NODE_TEMPERATURE, side: 'above', threshold: '95' },
  },
];

/** Step 1 for a probe on a Prometheus query. `onEnter` tries it without the wait. */
export function QueryFields({
  value,
  errors,
  refused,
  onChange,
  onEnter,
}: {
  value: QueryForm;
  errors: Pick<FieldErrors, 'name' | 'query' | 'threshold'>;
  /** Why the trial refused the query, or null. */
  refused: string | null;
  onChange(part: Partial<QueryForm>): void;
  onEnter(): void;
}) {
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !e.repeat && !e.nativeEvent.isComposing) onEnter();
  };
  const field = { className: 'font-mono', autoComplete: 'off', spellCheck: false, onKeyDown };
  return (
    <div className="flex flex-col gap-3">
      <StepTitle n={1} title="What it checks" />
      <Input
        label="Name"
        {...field}
        value={value.name}
        description="Shown on the hosts, in the errors and in the drain reason."
        error={errors.name ?? undefined}
        onChange={(e) => onChange({ name: e.target.value })}
      />
      <Input
        label="Query"
        {...field}
        value={value.query}
        description="One value for each host, by its host label. The same language as the alert rules."
        error={errors.query ?? refused ?? undefined}
        onChange={(e) => onChange({ query: e.target.value })}
      />
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-(--color-text-secondary)">
        Examples:
        {EXAMPLES.map(({ label, form }) => (
          <Button key={label} variant="link" size="xs" onClick={() => onChange(form)}>
            {label}
          </Button>
        ))}
      </p>
      <div className="grid grid-cols-2 gap-3">
        <Select
          label="Fails when it is"
          options={SIDES}
          value={value.side}
          onChange={(e) => onChange({ side: e.target.value as QueryForm['side'] })}
        />
        <Input
          label="Threshold"
          {...field}
          inputMode="decimal"
          value={value.threshold}
          error={errors.threshold ?? undefined}
          onChange={(e) => onChange({ threshold: e.target.value })}
        />
      </div>
    </div>
  );
}
