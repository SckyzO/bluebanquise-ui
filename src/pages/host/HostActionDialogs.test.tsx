import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { wholeDetail } from '../../data/fixtures/hosts';
import { RoleContext, roleValue } from '../../app/role';
import { CAN_NOTHING } from '../../data/fixtures/can';
import { DataSourceProvider, type Can, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { HostActionDialogs } from './HostActionDialogs';

const DIALOGS = {
  run: { role: 'dialog', name: 'Back to production: c017' },
  logbook: { role: 'dialog', name: 'Add a logbook entry for c017' },
  takeOver: { role: 'alertdialog', name: 'Take over c017' },
};

/** The dialogs an operator gets on c017, out of production and held by mlefevre. */
function opened(can: Can): string[] {
  const real = createSimulatorSource();
  real.store.claim(['c017'], 'mlefevre', true);
  const source: DataSource = { ...real, can };
  const detail = wholeDetail(source.hostDetail('c017'));
  const role = roleValue({ user: 'jdoe', role: 'operator' }, can, null);
  return (['run', 'logbook', 'takeOver'] as const).filter((kind) => {
    const onClose = vi.fn();
    const { unmount } = render(
      <DataSourceProvider source={source}>
        <RoleContext value={role}>
          <HostActionDialogs
            detail={detail}
            steps={[{ id: 'probe', state: 'todo' }]}
            production="out"
            record={null}
            request={{ kind }}
            prefill=""
            onClose={onClose}
            onRun={() => {}}
          />
        </RoleContext>
      </DataSourceProvider>
    );
    const { role: asked, name } = DIALOGS[kind];
    const shown = screen.queryByRole(asked, { name }) !== null;
    // One that does not open gives its request back.
    expect(onClose).toHaveBeenCalledTimes(shown ? 0 : 1);
    unmount();
    return shown;
  });
}

describe('HostActionDialogs', () => {
  it('on a source that only acts on the packs, opens the run and nothing that writes in the store', () => {
    expect(opened({ ...CAN_NOTHING, actions: true })).toEqual(['run']);
  });

  it('on a source that only has a store, opens the logbook and the take-over, not the run', () => {
    expect(opened({ ...CAN_NOTHING, store: true })).toEqual(['logbook', 'takeOver']);
  });
});
