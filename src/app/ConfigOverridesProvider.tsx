import { useMemo, useState, type ReactNode } from 'react';
import { ConfigContext, type LoadedConfig } from '../config';
import { clearOverrides, applyOverrides, loadOverrides, saveOverrides } from './configOverrides';
import {
  ConfigOverridesContext,
  type ConfigOverridesContextValue,
} from './configOverridesContext';

// The deployed config with the admin's overrides on top: the demo's stand-in for editing
// config.json. Saved in this browser only.
export function ConfigOverridesProvider({
  loaded,
  children,
}: {
  loaded: LoadedConfig;
  children: ReactNode;
}) {
  const [overrides, setState] = useState(loadOverrides);

  const effective = useMemo<LoadedConfig>(
    () => ({ config: applyOverrides(loaded.config, overrides), warning: loaded.warning }),
    [loaded, overrides]
  );
  const value = useMemo<ConfigOverridesContextValue>(
    () => ({
      deployed: loaded.config,
      overrides,
      setOverrides: (o) => {
        saveOverrides(o);
        setState(o);
      },
      clear: () => {
        clearOverrides();
        setState({});
      },
    }),
    [loaded, overrides]
  );
  return (
    <ConfigOverridesContext value={value}>
      <ConfigContext value={effective}>{children}</ConfigContext>
    </ConfigOverridesContext>
  );
}
