import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { createSimulatorSource } from '../sim';
import { DirectorProvider } from './directorContext';
import { RoleContext } from './role';
import { ShortcutsHelp } from './ShortcutsHelp';

describe('ShortcutsHelp', () => {
  it('the help draws s, ⇧ S and PgDn', () => {
    render(
      <RoleContext value={{ user: 'jdoe', role: 'operator', setRole: () => {}, canAct: true }}>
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

  it('gives the focus to the page heading when it closes and nothing had the focus', () => {
    // Open from the first render, with the focus on <body>: Cosmos has nothing to give it back to.
    // (Its return to an opener is checked in the browser, focus.spec.ts: jsdom ignores `inert`,
    // and React gives the focus back to the dialog that is leaving.)
    function Page() {
      const [open, setOpen] = useState(true);
      return (
        <RoleContext value={{ user: 'jdoe', role: 'operator', setRole: () => {}, canAct: true }}>
          <main>
            <h1>Alerts</h1>
          </main>
          <ShortcutsHelp open={open} onOpenChange={setOpen} />
        </RoleContext>
      );
    }
    render(<Page />);
    fireEvent.click(screen.getByRole('button', { name: 'Close keyboard shortcuts' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Alerts' })).toHaveFocus();
  });
});
