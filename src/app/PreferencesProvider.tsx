import { applyAppearance, watchSystemTheme, type CustomizerValue } from '@sckyzo/cosmos-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { loadAppearance, saveAppearance } from './appearance';
import { PreferencesContext, type PreferencesContextValue } from './preferencesContext';
import { loadPreferences, savePreferences } from './preferences';

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [preferences, setPreferences] = useState(loadPreferences);
  const [appearance, setAppearance] = useState<CustomizerValue>(loadAppearance);

  // Another tab wrote a key: take its record, so this tab's next write starts from it and does not
  // put back what it held. Writing the same value fires no event, so a reload cannot echo.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'bbui.preferences') setPreferences(loadPreferences());
      if (e.key === 'bbui.appearance') setAppearance(loadAppearance());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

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
      // The updater form reads the value as it is when it runs, for a change that comes after an
      // await (the permission prompt) and must not put back what was changed meanwhile.
      setPreference: (key, next) =>
        setPreferences((current) => ({
          ...current,
          [key]: typeof next === 'function' ? next(current[key]) : next,
        })),
      appearance,
      setAppearance,
    }),
    [preferences, appearance]
  );
  return <PreferencesContext value={value}>{children}</PreferencesContext>;
}
