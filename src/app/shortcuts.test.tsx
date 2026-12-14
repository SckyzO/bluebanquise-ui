import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSimulatorSource } from '../sim';
import { DirectorHost } from './DirectorHost';
import { PreferencesProvider } from './PreferencesProvider';
import { RoleContext, type Role } from './role';
import { ShortcutsHelp } from './ShortcutsHelp';
import { useGlobalShortcuts, useShortcut } from './shortcuts';

beforeEach(() => localStorage.clear());
afterEach(() => vi.useRealTimers());

// What the Shell does: the global keys, and the help they open.
function Keys() {
  const [help, setHelp] = useState(false);
  useGlobalShortcuts(() => setHelp(true));
  return <ShortcutsHelp open={help} onOpenChange={setHelp} />;
}

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function show(role: Role = 'operator', extra: React.ReactNode = null, bareFilter = true) {
  const source = createSimulatorSource();
  render(
    <RoleContext value={{ role, setRole: () => {}, canAct: role !== 'viewer' }}>
      <PreferencesProvider>
        <MemoryRouter initialEntries={['/']}>
          <Keys />
          <DirectorHost director={source.director} />
          <input aria-label="Field" />
          {bareFilter && <input aria-label="Page filter" data-shortcut-filter="" />}
          {extra}
          <Where />
        </MemoryRouter>
      </PreferencesProvider>
    </RoleContext>
  );
}

const press = (key: string, init: KeyboardEventInit = {}, target: Element = document.body) =>
  fireEvent.keyDown(target, { key, ...init });
const where = () => screen.getByTestId('where').textContent;
const help = () => screen.queryByRole('dialog', { name: 'Keyboard shortcuts' });

describe('the global shortcuts', () => {
  it('? opens the help', () => {
    show();
    expect(help()).toBeNull();
    press('?', { shiftKey: true });
    expect(help()).toBeInTheDocument();
  });

  it('the help lists the alert list keys, and a viewer sees only the keys it can use', () => {
    show('operator');
    press('?', { shiftKey: true });
    const dialog = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(within(dialog).getByText('Silence the focused alert for 2 h')).toBeInTheDocument();
    expect(within(dialog).getByText('Slurm')).toBeInTheDocument();
    cleanup();
    show('viewer');
    press('?', { shiftKey: true });
    const viewer = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(within(viewer).getByText('Next or previous alert')).toBeInTheDocument();
    expect(within(viewer).getByText('Fold or unfold its group')).toBeInTheDocument();
    for (const hidden of [
      'Silence the focused alert for 2 h',
      'Silence its host for 2 h',
      'Slurm',
      'Logs',
    ]) {
      expect(within(viewer).queryByText(hidden)).not.toBeInTheDocument();
    }
  });

  it('/ focuses the page filter', () => {
    show();
    press('/');
    expect(screen.getByLabelText('Page filter')).toHaveFocus();
  });

  it('/ focuses the input inside a wrapper marked as the filter', () => {
    const wrapper = (
      <div data-shortcut-filter="">
        <button>Other</button>
        <input aria-label="Inner" />
      </div>
    );
    show('operator', wrapper, false);
    press('/');
    expect(screen.getByLabelText('Inner')).toHaveFocus();
  });

  it('g then a opens /alerts; g then a after 1.5 s does nothing', () => {
    vi.useFakeTimers();
    show();
    press('g');
    press('a');
    expect(where()).toBe('/alerts');
    press('g');
    press('o');
    expect(where()).toBe('/');
    press('g');
    act(() => void vi.advanceTimersByTime(1600));
    press('a');
    expect(where()).toBe('/');
  });

  it.each([
    ['o', '/'],
    ['h', '/hosts'],
    ['s', '/slurm'],
    ['l', '/logs'],
  ])('g then %s opens %s', (key, path) => {
    show();
    press('g');
    press('a');
    press('g');
    press(key);
    expect(where()).toBe(path);
  });

  it('the key that completes g then s is not also seen by another s shortcut', () => {
    const seen = vi.fn();
    function Other() {
      useShortcut('s', seen);
      return null;
    }
    show('operator', <Other />);
    press('s');
    expect(seen).toHaveBeenCalledTimes(1);
    press('g');
    press('s');
    expect(where()).toBe('/slurm');
    expect(seen).toHaveBeenCalledTimes(1);
    // A key that cancels the sequence is consumed too; then s works again.
    press('g');
    press('q');
    press('s');
    expect(seen).toHaveBeenCalledTimes(2);
  });

  it('a lone o does nothing, and g keeps its turn only once', () => {
    show();
    press('o');
    press('g');
    press('a');
    press('a');
    expect(where()).toBe('/alerts');
    press('h');
    expect(where()).toBe('/alerts');
  });

  it('g then s does nothing for a viewer, g then a still works', () => {
    show('viewer');
    press('g');
    press('s');
    press('g');
    press('l');
    expect(where()).toBe('/');
    press('g');
    press('a');
    expect(where()).toBe('/alerts');
  });

  it('nothing fires while typing in an input, or with Ctrl, Meta or Alt held', () => {
    show();
    const field = screen.getByLabelText('Field');
    press('?', { shiftKey: true }, field);
    press('g', {}, field);
    press('a', {}, field);
    press('/', {}, field);
    expect(help()).toBeNull();
    expect(where()).toBe('/');
    expect(field).not.toHaveFocus();
    for (const mod of ['ctrlKey', 'metaKey', 'altKey']) {
      press('g', { [mod]: true });
      press('a', { [mod]: true });
      press('/', { [mod]: true });
    }
    expect(where()).toBe('/');
    expect(screen.getByLabelText('Page filter')).not.toHaveFocus();
  });

  it('leaves an event that was already handled alone', () => {
    show('operator', <button onKeyDown={(e) => e.preventDefault()}>Cell</button>);
    press('g');
    press('a', {}, screen.getByRole('button', { name: 'Cell' }));
    expect(where()).toBe('/');
  });

  it('the Keyboard switch off disables ? / g, and Shift + D still toggles the Director', () => {
    localStorage.setItem(
      'bbui.preferences',
      JSON.stringify({ version: 1, keyboard: { single: false } })
    );
    show();
    press('?', { shiftKey: true });
    press('/');
    press('g');
    press('a');
    expect(help()).toBeNull();
    expect(where()).toBe('/');
    expect(screen.getByLabelText('Page filter')).not.toHaveFocus();
    expect(screen.queryByRole('region', { name: 'Director' })).toBeNull();
    press('D', { shiftKey: true });
    expect(screen.getByRole('region', { name: 'Director' })).toBeInTheDocument();
  });

  it('does nothing behind a modal dialog, and ? does not open the help over it', () => {
    show(
      'operator',
      <div role="dialog" aria-modal="true" aria-label="Detail">
        <button>Close</button>
      </div>
    );
    press('g');
    press('a');
    press('/');
    press('?', { shiftKey: true });
    expect(where()).toBe('/');
    expect(screen.getByLabelText('Page filter')).not.toHaveFocus();
    expect(help()).toBeNull();
  });

  it('a closed dialog the layout keeps in the DOM (inert, hidden) does not block the keys', () => {
    show(
      'operator',
      <div role="dialog" aria-modal="true" aria-hidden="true" inert aria-label="Closed drawer" />
    );
    press('g');
    press('a');
    expect(where()).toBe('/alerts');
  });

  it('does nothing behind the help itself', () => {
    show();
    press('?', { shiftKey: true });
    press('g');
    press('a');
    expect(where()).toBe('/');
  });
});

describe('useShortcut', () => {
  function One({
    onKey,
    opts,
  }: {
    onKey: (e: KeyboardEvent) => void;
    opts?: Parameters<typeof useShortcut>[2];
  }) {
    useShortcut('j', onKey, opts);
    return <div role="listbox" aria-label="Widget" tabIndex={0} />;
  }
  const mount = (onKey: (e: KeyboardEvent) => void, opts?: Parameters<typeof useShortcut>[2]) =>
    render(
      <PreferencesProvider>
        <One onKey={onKey} opts={opts} />
      </PreferencesProvider>
    );

  it('matches the key, and Shift only when asked', () => {
    const onKey = vi.fn();
    mount(onKey);
    press('j');
    expect(onKey).toHaveBeenCalledTimes(1);
    press('J', { shiftKey: true });
    expect(onKey).toHaveBeenCalledTimes(1);
    press('k');
    expect(onKey).toHaveBeenCalledTimes(1);
  });

  it('with shift: true, matches Shift + the letter only', () => {
    const onKey = vi.fn();
    mount(onKey, { shift: true });
    press('j');
    expect(onKey).not.toHaveBeenCalled();
    press('J', { shiftKey: true });
    expect(onKey).toHaveBeenCalledTimes(1);
  });

  it('enabled: false turns it off', () => {
    const onKey = vi.fn();
    mount(onKey, { enabled: false });
    press('j');
    expect(onKey).not.toHaveBeenCalled();
  });

  it('stays with a composite widget unless allowInWidget', () => {
    const onKey = vi.fn();
    const first = mount(onKey);
    press('j', {}, screen.getByRole('listbox'));
    expect(onKey).not.toHaveBeenCalled();
    first.unmount();
    mount(onKey, { allowInWidget: true });
    press('j', {}, screen.getByRole('listbox'));
    expect(onKey).toHaveBeenCalledTimes(1);
  });
});
