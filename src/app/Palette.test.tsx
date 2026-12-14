import { toast } from '@sckyzo/cosmos-react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { DataSourceProvider, type DataSource } from '../data/source';
import { createSimulatorSource } from '../sim';
import { Palette } from './Palette';
import { RoleContext, type Role } from './role';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

// cmdk scrolls the selected item into view; jsdom has no layout.
beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => vi.clearAllMocks());

function Host({ onShortcuts }: { onShortcuts: () => void }) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <Palette open={open} onOpenChange={setOpen} onShowShortcuts={onShortcuts} />
      <p data-testid="path">{useLocation().pathname}</p>
    </>
  );
}

function open(role: Role = 'operator') {
  const source = createSimulatorSource();
  const acts = {
    ...source.act,
    probe: vi.fn(source.act.probe),
    drain: vi.fn(source.act.drain),
    power: vi.fn(source.act.power),
  };
  const onShortcuts = vi.fn();
  const spied: DataSource = { ...source, act: acts };
  render(
    <DataSourceProvider source={spied}>
      <RoleContext value={{ role, setRole: () => {}, canAct: role !== 'viewer' }}>
        <MemoryRouter>
          <Host onShortcuts={onShortcuts} />
        </MemoryRouter>
      </RoleContext>
    </DataSourceProvider>
  );
  return { acts, onShortcuts };
}

const type = (text: string) =>
  fireEvent.change(screen.getByRole('combobox'), { target: { value: text } });
const item = (name: string | RegExp) => screen.getByRole('option', { name });

describe('the command palette', () => {
  it('lists Settings, and opens /settings with it', () => {
    open();
    type('settings');
    fireEvent.click(item(/Settings/));
    expect(screen.getByTestId('path')).toHaveTextContent('/settings');
  });

  it('lists Keyboard shortcuts, and opens the help with it', () => {
    const { onShortcuts } = open('viewer');
    type('shortcuts');
    fireEvent.click(item(/Keyboard shortcuts/));
    expect(onShortcuts).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it.each(['help', '?', 'keys'])('finds Keyboard shortcuts when %s is typed', (text) => {
    open('viewer');
    type(text);
    expect(item(/Keyboard shortcuts/)).toBeInTheDocument();
  });

  it('files Keyboard shortcuts under Help, not under Pages', () => {
    open('viewer');
    type('shortcuts');
    const group = item(/Keyboard shortcuts/).closest('[cmdk-group]')!;
    expect(group).toHaveTextContent('Help');
    expect(group).not.toHaveTextContent('Pages');
  });

  it('lists the pages, and the hosts that match what is typed', () => {
    open();
    expect(item(/Overview/)).toBeInTheDocument();
    expect(item(/Logs/)).toBeInTheDocument();
    type('g04');
    expect(item(/g042/)).toBeInTheDocument();
  });

  it('offers Probe, Drain, Start maintenance and Power reset on a node set', () => {
    const { acts } = open();
    type('c[001-004]');
    for (const name of ['Probe', 'Drain…', 'Start maintenance…', 'Power reset…']) {
      expect(item(name)).toBeInTheDocument();
    }
    fireEvent.click(item('Probe'));
    expect(acts.probe).toHaveBeenCalledWith(['c001', 'c002', 'c003', 'c004'], 'jdoe');
    expect(toast.success).toHaveBeenCalledWith('Probe c[001-004]', expect.anything());
  });

  it('asks a reason before it drains', () => {
    const { acts } = open();
    type('c[001-002]');
    fireEvent.click(item('Drain…'));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Drain c[001-002]')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Drain' })).toBeDisabled();
    expect(acts.drain).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'disk swap' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Drain' }));
    expect(acts.drain).toHaveBeenCalledWith(['c001', 'c002'], 'disk swap', 'jdoe');
  });

  it('asks a confirmation before it resets', () => {
    const { acts } = open();
    type('c[001-002]');
    fireEvent.click(item('Power reset…'));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Power reset c[001-002]?');
    expect(acts.power).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(acts.power).toHaveBeenCalledWith(['c001', 'c002'], 'reset', 'jdoe');
  });

  it('offers no Drain on a set that holds a host Slurm does not run', () => {
    open();
    type('io[01-02]');
    expect(item('Probe')).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Drain…' })).toBeNull();
  });

  it('gives a viewer the pages that open for them, and no action', () => {
    open('viewer');
    expect(item(/Overview/)).toBeInTheDocument();
    expect(item(/Alerts/)).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Slurm/ })).toBeNull();
    type('c[001-004]');
    expect(screen.queryByRole('option', { name: 'Probe' })).toBeNull();
    expect(screen.queryByRole('option', { name: /c001/ })).toBeNull();
  });
});
