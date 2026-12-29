import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Host } from '../../data/model';
import { makeHosts } from '../../pages/operations/fixtures/ops';
import { renderOn } from './fixtures/render';
import { RackBars } from './RackBars';

const island = { island: 'Iceberg 2' };
const rack = (nodeset: string, name: string, over: Partial<Host> = {}) =>
  makeHosts(nodeset, { rack: name, ...island, ...over });

const hosts = () => [
  ...rack('c[001-032]', 'r201'),
  ...rack('c[033-064]', 'r202', { fed: 'error' }),
  ...rack('c[065-090]', 'r203', { fed: 'maintenance' }),
  ...rack('c[091-096]', 'r203'),
  ...makeHosts('c[1313-1344]', { island: 'Iceberg 3', fed: 'error' }),
  ...makeHosts('st[1-3]', { group: 'fn_storage', slurm: null }),
  ...makeHosts('st4', { group: 'fn_storage', slurm: null, fed: 'error' }),
];

const line = (name: string) => screen.getByRole('group', { name });

describe('RackBars', () => {
  it('draws a line per island and one per group that keeps marks, with their counts', () => {
    renderOn(hosts(), <RackBars layer="fed" onUnit={() => {}} />);
    expect(screen.getAllByRole('group').map((g) => g.querySelector('p')!.textContent)).toEqual([
      'Iceberg 2',
      'Iceberg 3',
      'fn_storage',
    ]);
    expect(line('Iceberg 2')).toHaveTextContent('96 nodes, 32 out');
    expect(line('Iceberg 2')).toHaveTextContent('32 error, 26 maintenance');
    expect(line('fn_storage')).toHaveTextContent('4 nodes, 1 out');
    expect(line('fn_storage')).toHaveTextContent('1 error');
    expect(within(line('fn_storage')).getByRole('img')).toHaveAccessibleName(/OK.*3.*Error.*1/);
    expect(within(line('fn_storage')).queryByRole('button')).not.toBeInTheDocument();
  });

  it('says all OK of a line with nothing to say', () => {
    renderOn(rack('c[001-032]', 'r201'), <RackBars layer="fed" onUnit={() => {}} />);
    expect(line('Iceberg 2')).toHaveTextContent('all OK');
  });

  it('writes a long count with a space', () => {
    renderOn(
      makeHosts('c[0001-1280]', { ...island, fed: 'maintenance' }),
      <RackBars layer="fed" onUnit={() => {}} />
    );
    expect(line('Iceberg 2').textContent).toContain('1\u00a0280 maintenance');
  });

  it('names its whole racks and slices, each a button that hands it over', () => {
    const onUnit = vi.fn();
    renderOn(hosts(), <RackBars layer="fed" onUnit={onUnit} />);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'rack r202, whole',
      'rack r203, whole',
      'c[1313-1344], whole',
    ]);
    expect(screen.getByRole('button', { name: 'rack r202, whole, error' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'rack r203, whole, maintenance' })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'c[1313-1344], whole, error' }));
    expect(onUnit.mock.calls[0]![0]).toMatchObject({ kind: 'slice', name: 'c[1313-1344]' });
  });

  it('presses the whole racks whose nodes are all picked, and none where none is picked from', () => {
    const picked = new Set(makeHosts('c[033-064]').map((h) => h.name));
    renderOn(hosts(), <RackBars layer="fed" picked={picked} onUnit={() => {}} />);
    const pressed = (name: string) =>
      screen.getByRole('button', { name }).getAttribute('aria-pressed');
    expect(pressed('rack r202, whole, error')).toBe('true');
    expect(pressed('rack r203, whole, maintenance')).toBe('false');
    cleanup();
    renderOn(hosts(), <RackBars layer="fed" onUnit={() => {}} />);
    expect(pressed('rack r202, whole, error')).toBeNull();
  });

  it('says that a layer waits, over an empty bar', () => {
    renderOn(hosts(), <RackBars layer="sup" onUnit={() => {}} />, (s) => ({
      ...s,
      reads: { ...s.reads, supervisionSummary: { ...s.reads.supervisionSummary, asOf: null } },
    }));
    expect(line('Iceberg 2')).toHaveTextContent('No data yet');
    expect(line('Iceberg 2')).not.toHaveTextContent('out');
    expect(within(line('Iceberg 2')).getByRole('img')).toHaveAccessibleName('No data yet');
  });
});
