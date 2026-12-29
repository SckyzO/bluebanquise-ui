// A map by rack drawn over hosts made by hand, on a source whose ticks the test gives.
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { RoleContext, roleValue } from '../../../app/role';
import type { Host, Snapshot } from '../../../data/model';
import { DataSourceProvider } from '../../../data/source';
import { createSimulatorSource } from '../../../sim';
import { handTicked } from '../../../test-ticks';

export function renderOn(
  hosts: Host[],
  view: ReactNode,
  change: (s: Snapshot) => Snapshot = (s) => s
) {
  const { source, tick } = handTicked(createSimulatorSource());
  tick((s) => change({ ...s, hosts }));
  const rendered = render(
    <DataSourceProvider source={source}>
      <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, source.can, () => {})}>
        <MemoryRouter>{view}</MemoryRouter>
      </RoleContext>
    </DataSourceProvider>
  );
  return { ...rendered, tick };
}
