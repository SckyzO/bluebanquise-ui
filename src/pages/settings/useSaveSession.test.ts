import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { SettingsTab } from './settingsTabs';
import type { useConfigDraft } from './useConfigDraft';
import { useSaveSession } from './useSaveSession';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn() }),
}));

afterEach(() => {
  document.body.innerHTML = '';
});

it('an edit after a failed Save stops the tab it was opening from taking the focus later', () => {
  // A form with a field in red on Operations, and the focus elsewhere.
  const form = document.createElement('form');
  const red = document.createElement('input');
  red.setAttribute('aria-invalid', 'true');
  const elsewhere = document.createElement('input');
  form.append(red);
  document.body.append(form, elsewhere);
  const errors = { 'operations.ageAmberMin': 'Enter a number below the red age' };
  const configDraft = {
    errors,
    allErrors: errors,
    showErrors: vi.fn(),
    dirty: true,
    save: vi.fn(() => false),
    discard: vi.fn(),
    backToDeployed: vi.fn(),
  } as unknown as ReturnType<typeof useConfigDraft>;
  // The tab change the failed Save asks for does not happen: the person went on elsewhere.
  const setTab = vi.fn();
  const { result, rerender } = renderHook(
    ({ tab }: { tab: SettingsTab }) => useSaveSession(configDraft, tab, setTab),
    { initialProps: { tab: 'general' } }
  );
  result.current.form.current = form;

  act(() => result.current.onSave());
  expect(setTab).toHaveBeenCalledWith('operations');
  act(() => result.current.edited('clusterName'));
  elsewhere.focus();
  rerender({ tab: 'operations' });
  expect(document.activeElement).toBe(elsewhere);
});
