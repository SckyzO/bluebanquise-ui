import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createSimulatorSource } from '../sim';
import { DirectorProvider } from './directorContext';
import { RoleContext } from './role';
import { ShortcutsHelp } from './ShortcutsHelp';

describe('ShortcutsHelp', () => {
  it('the help draws s, ⇧ S and PgDn', () => {
    render(
      <RoleContext value={{ role: 'operator', setRole: () => {}, canAct: true }}>
        <DirectorProvider director={createSimulatorSource().director}>
          <ShortcutsHelp open onOpenChange={() => {}} />
        </DirectorProvider>
      </RoleContext>
    );
    const dialog = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    const caps = [...dialog.querySelectorAll('kbd')].map((k) => k.textContent).join(' ');
    // "Silence the focused alert" is `s`, "Silence its host" is `shift+s`, the clicker is PageDown.
    expect(caps).toContain('↵ s ⇧ S x');
    expect(caps).toContain('→ PgDn Esc');
  });
});
