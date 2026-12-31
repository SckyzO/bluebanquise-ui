// Test helper: the panel that adds a probe, opened from its button.
import { act, fireEvent, screen, within } from '@testing-library/react';
import { vi } from 'vitest';

/**
 * Opens "Add a probe" from the page's button. Its code comes on demand: wait for it, however long
 * the machine takes, and not for a second. No fake timer brings it either.
 */
export async function openProbePanel() {
  fireEvent.click(screen.getByRole('button', { name: 'Add a probe' }));
  await act(() => vi.dynamicImportSettled());
  return within(screen.getByRole('dialog', { name: 'Add a probe' }));
}
