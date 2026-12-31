// Test helper: a panel of the probes, opened from its button.
import { act, fireEvent, screen, within } from '@testing-library/react';
import { vi } from 'vitest';

/**
 * Opens the panel `title` from the button `name`: "Add a probe" by default. Its code comes on
 * demand: wait for it, however long the machine takes, and not for a second. No fake timer brings it
 * either.
 */
export async function openProbePanel(name = 'Add a probe', title = name) {
  fireEvent.click(screen.getByRole('button', { name }));
  await act(() => vi.dynamicImportSettled());
  return within(screen.getByRole('dialog', { name: title }));
}
