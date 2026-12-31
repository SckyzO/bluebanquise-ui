import type { ComponentProps } from 'react';
import type { AddProbePanel as AddPanel } from './AddProbePanel';
import { onDemand } from './onDemand';
import type { TestProbePanel as TestPanel } from './TestProbePanel';

export const AddProbePanel = onDemand<ComponentProps<typeof AddPanel>>('Add a probe', () =>
  import('./AddProbePanel').then((module) => module.AddProbePanel)
);

export const TestProbePanel = onDemand<ComponentProps<typeof TestPanel>>('Test a probe', () =>
  import('./TestProbePanel').then((module) => module.TestProbePanel)
);
