import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { PreferencesProvider } from '../../app/PreferencesProvider';
import { RoleContext, roleValue } from '../../app/role';
import { CAN_ALL } from '../../data/fixtures/can';
import { DataSourceProvider } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { KeyboardSection } from './KeyboardSection';
import { NotificationsSection } from './NotificationsSection';

beforeEach(() => localStorage.clear());

describe('the preference sections', () => {
  it('Send a test sits in the card header', () => {
    render(
      <PreferencesProvider>
        <NotificationsSection id="notifications" title="Notifications" />
      </PreferencesProvider>
    );
    const send = screen.getByRole('button', { name: 'Send a test' });
    // The card header is the nearest ancestor of the button that holds the title too.
    const title = screen.getByRole('heading', { name: 'Notifications' });
    let header = send.parentElement;
    while (header && !header.contains(title)) header = header.parentElement;
    const firstRow = screen.getByText('Browser notifications');
    expect(header).not.toBeNull();
    expect(header).not.toContainElement(firstRow);
    // Before the first row, which is Browser notifications.
    expect(send.compareDocumentPosition(firstRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('Keyboard has no Most used list', () => {
    render(
      <DataSourceProvider source={createSimulatorSource()}>
        <RoleContext value={roleValue({ user: 'jdoe', role: 'admin' }, CAN_ALL, () => {})}>
          <PreferencesProvider>
            <KeyboardSection id="keyboard" title="Keyboard" />
          </PreferencesProvider>
        </RoleContext>
      </DataSourceProvider>
    );
    expect(screen.queryByRole('list', { name: 'Most used' })).toBeNull();
    expect(screen.queryByText('Most used')).toBeNull();
  });
});
