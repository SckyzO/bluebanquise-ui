import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ConfigContext, type LoadedConfig } from '../config';
import { clearOverrides, applyOverrides, loadOverrides, saveOverrides } from './configOverrides';
import { ConfigOverridesContext, type ConfigOverridesContextValue } from './configOverridesContext';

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

  // Another tab saved or cleared the overrides: take its record.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'bbui.config') setState(loadOverrides());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const effective = useMemo<LoadedConfig>(
    () => ({ config: applyOverrides(loaded.config, overrides), warning: loaded.warning }),
    [loaded, overrides]
  );
  const value = useMemo<ConfigOverridesContextValue>(
    () => ({
      editable: true,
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
    [overrides]
  );
  return (
    <ConfigOverridesContext value={value}>
      <ConfigContext value={effective}>{children}</ConfigContext>
    </ConfigOverridesContext>
  );
}
