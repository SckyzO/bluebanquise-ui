import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../app/appearance';
import { DEFAULT_PREFERENCES } from '../../app/preferences';
import { PreferencesContext } from '../../app/preferencesContext';
import { formatFull } from '../../app/time';
import type { LogbookEntry } from '../../data/model';
import { createSimulatorSource } from '../../sim';
import { addLogbookEntry } from '../../sim/bbui';
import { createWorld } from '../../sim/world';
import { Logbook } from './Logbook';

const MIN = 60_000;

// The zone is UTC, so the times do not depend on the machine.
function renderLogbook(entries: LogbookEntry[]) {
  const onAdd = vi.fn();
  render(
    <PreferencesContext
      value={{
        preferences: { ...DEFAULT_PREFERENCES, times: 'utc' },
        setPreference: () => {},
        appearance: DEFAULT_APPEARANCE,
        setAppearance: () => {},
      }}
    >
      <Logbook host="c017" entries={entries} onAdd={onAdd} />
    </PreferencesContext>
  );
  return { onAdd };
}

describe('Logbook', () => {
  it('lists the entries newest first in its six columns', () => {
    // Written oldest first, read through the store as the page reads it.
    const world = createWorld(Date.now());
    const older = world.now - 3 * 24 * 60 * MIN;
    const newer = world.now - 20 * MIN;
    addLogbookEntry(
      world,
      'c017',
      { text: 'Reseated the IB cable', part: null, serial: null, ticket: null },
      'jdoe',
      older
    );
    addLogbookEntry(
      world,
      'c017',
      { text: 'Fan 3 replaced', part: 'Fan module', serial: 'FN3C017', ticket: 'RMA 90412' },
      'mlefevre',
      newer
    );
    const entries = createSimulatorSource(world).hostDetail('c017')!.store.logbook;
    renderLogbook(entries);

    const table = screen.getByRole('table', { name: 'Logbook of c017' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent)
    ).toEqual(['When', 'What was done', 'Part', 'Serial', 'Ticket or RMA', 'By']);
    const rows = within(table)
      .getAllByRole('row')
      .slice(1)
      .map((r) =>
        within(r)
          .getAllByRole('cell')
          .map((c) => c.textContent)
      );
    // Every time in full, in the chosen zone; an empty field is a dash.
    expect(rows).toEqual([
      [
        formatFull(newer, 'UTC'),
        'Fan 3 replaced',
        'Fan module',
        'FN3C017',
        'RMA 90412',
        'mlefevre',
      ],
      [formatFull(older, 'UTC'), 'Reseated the IB cable', '—', '—', '—', 'jdoe'],
    ]);
    expect(rows[0]![0]).toMatch(/^\d\d [A-Z][a-z]{2} \d{4} \d\d:\d\d UTC$/);
    expect(within(table).getByText('FN3C017')).toHaveClass('font-mono');
  });

  it('keeps What was done at least 10rem wide', () => {
    const entry = { text: 'DIMM B2 replaced', part: null, serial: null, ticket: null };
    const world = createWorld(Date.now());
    addLogbookEntry(world, 'c017', entry, 'jdoe');
    renderLogbook(createSimulatorSource(world).hostDetail('c017')!.store.logbook);
    // The table asks its fixed columns, 48rem, then 10rem for the one that takes the rest.
    expect(screen.getByRole('table', { name: 'Logbook of c017' }).style.minWidth).toBe(
      'calc(58rem)'
    );
  });

  it('says "No entry yet" with its sentence', () => {
    renderLogbook([]);
    expect(screen.getByText('No entry yet')).toBeInTheDocument();
    expect(
      screen.getByText('Write down each part swapped, with its serial and its ticket.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('is a card "Logbook" whose Add entry asks the page for the dialog', () => {
    const { onAdd } = renderLogbook([]);
    const card = screen.getByRole('region', { name: 'Logbook' });
    fireEvent.click(within(card).getByRole('button', { name: 'Add entry' }));
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it('carries the Demo badge of the Notes card', async () => {
    renderLogbook([]);
    const badge = screen.getByText('Demo');
    const card = screen.getByRole('region', { name: 'Logbook' });
    // After the title, before the Add entry button.
    expect(
      screen.getByRole('heading', { name: 'Logbook' }).compareDocumentPosition(badge) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      badge.compareDocumentPosition(within(card).getByRole('button', { name: 'Add entry' })) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(badge.closest('[tabindex="0"]')!.parentElement).not.toContainElement(
      within(card).getByRole('button', { name: 'Add entry' })
    );
    fireEvent.focus(badge.closest('[tabindex="0"]')!);
    expect(
      await screen.findByText(
        'Kept in this tab until reload. BBUI keeps logbook entries in its own database in phase 2, shared by the team.'
      )
    ).toBeInTheDocument();
  });
});
