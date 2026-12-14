import { applyAppearance, watchSystemTheme, type CustomizerValue } from '@sckyzo/cosmos-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { loadAppearance, saveAppearance } from './appearance';
import { PreferencesContext, type PreferencesContextValue } from './preferencesContext';
import { loadPreferences, savePreferences } from './preferences';

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [preferences, setPreferences] = useState(loadPreferences);
  const [appearance, setAppearance] = useState<CustomizerValue>(loadAppearance);

  useEffect(() => {
    savePreferences(preferences);
  }, [preferences]);

  useEffect(() => {
    applyAppearance(appearance);
    saveAppearance(appearance);
  }, [appearance]);

  // `applyAppearance` resolves System once: while it is chosen, apply it again when the device
  // turns light or dark.
  useEffect(() => {
    if (appearance.theme !== 'system') return;
    return watchSystemTheme(() => applyAppearance(appearance));
  }, [appearance]);

  const value = useMemo<PreferencesContextValue>(
    () => ({
      preferences,
      setPreference: (key, next) => setPreferences((current) => ({ ...current, [key]: next })),
      appearance,
      setAppearance,
    }),
    [preferences, appearance]
  );
  return <PreferencesContext value={value}>{children}</PreferencesContext>;
}
