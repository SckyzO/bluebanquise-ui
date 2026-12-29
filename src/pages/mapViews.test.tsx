// The view of the map that each of its two pages keeps, and starts with.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { RoleContext, roleValue } from '../app/role';
import { DataSourceProvider, type DataSource } from '../data/source';
import { createSimulatorSource } from '../sim';
import type { ClusterSize } from '../sim/site';
import { createWorld, DEFAULT_SEED } from '../sim/world';
import { handTicked } from '../test-ticks';
import { Overview } from './Overview';
import { Slurm } from './Slurm';

beforeEach(() => localStorage.clear());

const renderPage = (page: ReactNode, source: DataSource = createSimulatorSource()) =>
  render(
    <DataSourceProvider source={source}>
      <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, source.can, () => {})}>
        <MemoryRouter>{page}</MemoryRouter>
      </RoleContext>
    </DataSourceProvider>
  );

const views = () => within(screen.getByRole('radiogroup', { name: 'Map view' }));
const chosen = () => views().getByRole('radio', { checked: true }).textContent;
const choose = (view: string) => fireEvent.click(views().getByRole('radio', { name: view }));

describe('the view of the map', () => {
  it('is found again by a page mounted again, each of the two pages its own', () => {
    renderPage(<Overview />);
    choose('Bars');
    cleanup();
    renderPage(<Slurm />);
    expect(chosen()).toBe('Marks');
    choose('Racks');
    cleanup();
    renderPage(<Overview />);
    expect(chosen()).toBe('Bars');
    cleanup();
    renderPage(<Slurm />);
    expect(chosen()).toBe('Racks');
  });

  it('comes with its button when the inventory answers on an open page', () => {
    const size: ClusterSize = 'small';
    const world = createWorld(Date.now(), DEFAULT_SEED, size);
    const { source, tick } = handTicked(createSimulatorSource(world));
    const answered = source.getSnapshot();
    tick((s) => ({
      ...s,
      inventory: [],
      hosts: [],
      reads: { ...s.reads, inventory: { asOf: null, failure: null } },
    }));
    renderPage(<Overview />, source);
    expect(screen.queryByRole('radiogroup', { name: 'Map view' })).toBeNull();
    act(() => tick(() => answered));
    expect(chosen()).toBe('Hosts');
  });
});
