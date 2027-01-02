// Test helper: a panel of the probes, opened from its button.
import { act, fireEvent, screen, within } from '@testing-library/react';
import { vi } from 'vitest';
// The code of the panels, before the first test: when many files run at once, it can take longer to
// come than a test may last.
import '../AddProbePanel';
import '../TestProbePanel';

/**
 * Opens the panel `title` from the button `name`: "Add a probe…" by default. Its code comes on
 * demand: wait until it is there, not for a set time. No fake timer brings it either.
 */
export async function openProbePanel(name = 'Add a probe…', title = name.replace('…', '')) {
  fireEvent.click(screen.getByRole('button', { name }));
  await act(() => vi.dynamicImportSettled());
  return within(screen.getByRole('dialog', { name: title }));
}
