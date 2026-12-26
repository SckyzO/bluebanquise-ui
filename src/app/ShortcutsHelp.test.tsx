import { fireEvent, render, screen } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { DataSourceProvider } from '../data/source';
import { createSimulatorSource } from '../sim';
import { DirectorProvider } from './directorContext';
import { RoleContext, roleValue } from './role';
import { CAN_ALL, CAN_NOTHING } from '../data/fixtures/can';
import { ShortcutsHelp } from './ShortcutsHelp';

// The help lists the pages that open, which the source says.
const show = (page: ReactNode) =>
  render(<DataSourceProvider source={createSimulatorSource()}>{page}</DataSourceProvider>);

describe('ShortcutsHelp', () => {
  it('the help draws s, ⇧ S and PgDn', () => {
    show(
      <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, CAN_ALL, () => {})}>
        <DirectorProvider director={createSimulatorSource().director}>
          <ShortcutsHelp open onOpenChange={() => {}} />
        </DirectorProvider>
      </RoleContext>
    );
    const dialog = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    const caps = [...dialog.querySelectorAll('kbd')].map((k) => k.textContent).join(' ');
    // "Silence the focused alert" is `s`, "Silence its host" is `shift+s`, the clicker is PageDown.
    expect(caps).toContain('↵ s ⇧ S x');
    expect(caps).toContain('→ PgDn ← PgUp Esc');
  });

  it.each([
    ['on a source that cannot silence, leaves out the silence keys alone', CAN_NOTHING, 0],
    ['on a source that can only silence, lists them', { ...CAN_NOTHING, silences: true }, 1],
  ])('%s', (_, can, count) => {
    show(
      <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, can, () => {})}>
        <ShortcutsHelp open onOpenChange={() => {}} />
      </RoleContext>
    );
    expect(screen.queryAllByText('Silence the focused alert for 2 h')).toHaveLength(count);
    expect(screen.queryAllByText('Silence its host for 2 h')).toHaveLength(count);
    expect(screen.getByText('Open the focused alert')).toBeInTheDocument();
    expect(screen.getByText('Go to Slurm')).toBeInTheDocument();
  });

  it('gives the focus to the page heading when it closes and nothing had the focus', () => {
    // Open from the first render, with the focus on <body>: Cosmos has nothing to give it back to.
    // (Its return to an opener is checked in the browser, focus.spec.ts: jsdom ignores `inert`,
    // and React gives the focus back to the dialog that is leaving.)
    function Page() {
      const [open, setOpen] = useState(true);
      return (
        <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, CAN_ALL, () => {})}>
          <main>
            <h1>Alerts</h1>
          </main>
          <ShortcutsHelp open={open} onOpenChange={setOpen} />
        </RoleContext>
      );
    }
    show(<Page />);
    fireEvent.click(screen.getByRole('button', { name: 'Close keyboard shortcuts' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Alerts' })).toHaveFocus();
  });
});
