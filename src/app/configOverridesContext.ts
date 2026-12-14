import { createContext, useContext } from 'react';
import type { ConfigOverrides } from './configOverrides';

export type ConfigOverridesContextValue = {
  overrides: ConfigOverrides;
  setOverrides: (o: ConfigOverrides) => void;
  clear: () => void;
};

// A tree rendered without a provider has nothing to override; writing is a mistake.
const NO_PROVIDER = 'useConfigOverrides setters need a ConfigOverridesProvider';
const OUTSIDE: ConfigOverridesContextValue = {
  overrides: {},
  setOverrides: () => {
    throw new Error(NO_PROVIDER);
  },
  clear: () => {
    throw new Error(NO_PROVIDER);
  },
};

export const ConfigOverridesContext = createContext<ConfigOverridesContextValue>(OUTSIDE);

export function useConfigOverrides(): ConfigOverridesContextValue {
  return useContext(ConfigOverridesContext);
}
