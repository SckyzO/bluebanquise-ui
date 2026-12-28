import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { wholeDetail } from '../../data/fixtures/hosts';
import { RoleContext, roleValue } from '../../app/role';
import { CAN_ALL, CAN_NOTHING } from '../../data/fixtures/can';
import type { ProductionRecord } from '../../data/production';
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

  /** The reason that Back to production opens with, and its dialog, from `record`. */
  function proposed(record: ProductionRecord): { value: string; dialog: HTMLElement } {
    const source = createSimulatorSource();
    render(
      <DataSourceProvider source={source}>
        <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, CAN_ALL, null)}>
          <HostActionDialogs
            detail={wholeDetail(source.hostDetail('c017'))}
            steps={[{ id: 'probe', state: 'todo' }]}
            production="out"
            record={record}
            request={{ kind: 'run' }}
            prefill=""
            onClose={() => {}}
            onRun={() => {}}
          />
        </RoleContext>
      </DataSourceProvider>
    );
    const field = screen.getByRole<HTMLTextAreaElement>('textbox', { name: /^Reason/ });
    return { value: field.value, dialog: screen.getByRole('dialog') };
  }
  const RECORD = { kind: 'note', by: 'mlefevre', at: 1 } as const;

  it('proposes the text of the record as the reason, and says where it is from', () => {
    const { value, dialog } = proposed({ ...RECORD, text: 'Fan replaced', removed: null });
    expect(value).toBe('Fan replaced');
    expect(dialog).toHaveTextContent("From mlefevre's note, ");
  });

  it('proposes nothing from a record whose text was removed', () => {
    const removed = { by: 'alice', at: 2, reason: 'it held a password' };
    const { value, dialog } = proposed({ ...RECORD, text: '', removed });
    expect(value).toBe('');
    expect(dialog).not.toHaveTextContent('From mlefevre');
  });
});
