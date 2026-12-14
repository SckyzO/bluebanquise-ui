import { type CustomizerValue } from '@sckyzo/cosmos-react';
import { createContext, useContext } from 'react';
import { DEFAULT_APPEARANCE } from './appearance';
import { DEFAULT_PREFERENCES, type Preferences } from './preferences';

export type PreferencesContextValue = {
  preferences: Preferences;
  setPreference: <K extends Exclude<keyof Preferences, 'version'>>(
    key: K,
    value: Preferences[K] | ((current: Preferences[K]) => Preferences[K])
  ) => void;
  appearance: CustomizerValue;
  setAppearance: (value: CustomizerValue) => void;
};

// A page rendered without a provider (most page tests) reads the defaults; writing is a mistake.
const NO_PROVIDER = 'usePreferences setters need a PreferencesProvider';
const OUTSIDE: PreferencesContextValue = {
  preferences: DEFAULT_PREFERENCES,
  setPreference: () => {
    throw new Error(NO_PROVIDER);
  },
  appearance: DEFAULT_APPEARANCE,
  setAppearance: () => {
    throw new Error(NO_PROVIDER);
  },
};

export const PreferencesContext = createContext<PreferencesContextValue>(OUTSIDE);

export function usePreferences(): PreferencesContextValue {
  return useContext(PreferencesContext);
}
