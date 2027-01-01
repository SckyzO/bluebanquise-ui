import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { PreferencesProvider } from '../../app/PreferencesProvider';
import { RoleContext, roleValue } from '../../app/role';
import { CAN_ALL } from '../../data/fixtures/can';
import { DataSourceProvider } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { KeyboardSection } from './KeyboardSection';
import { NewsSection } from './NewsSection';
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

  describe('New since your visit', () => {
    const show = () =>
      render(
        <PreferencesProvider>
          <NewsSection id="news" title="New since your visit" />
        </PreferencesProvider>
      );
    const card = (name: string) => screen.getByRole('radio', { name });
    const stored = () => JSON.parse(localStorage.getItem('bbui.preferences')!).news;

    it('has an icon beside its title, as the other sections have', () => {
      const { container } = show();
      expect(container.querySelector('svg.lucide-sparkles')).toBeInTheDocument();
    });

    it('has three cards, each with its words and a drawing that no screen reader hears', () => {
      show();
      const group = screen.getByRole('radiogroup', { name: 'New since your visit' });
      expect(
        within(group)
          .getAllByRole('radio')
          .map((radio) => [radio.getAttribute('value'), (radio as HTMLInputElement).checked])
      ).toEqual([
        ['counter', true],
        ['banner', false],
        ['bell', false],
      ]);
      expect(card('Counter')).toHaveAccessibleDescription(
        'A number beside the title. Click it for the list. It takes no room on the page.'
      );
      expect(card('Banner')).toHaveAccessibleDescription(
        'A line across the page, with the newest by name. You close it, and it comes back when there is more.'
      );
      expect(card('Bell')).toHaveAccessibleDescription(
        'At the top of the notifications, on every page. The bell has the number, and you open it for the names.'
      );
      const drawings = group.querySelectorAll('svg');
      expect(drawings).toHaveLength(3);
      for (const drawing of drawings) expect(drawing).toHaveAttribute('aria-hidden', 'true');
      expect(
        screen.getByText(
          'Where Overview and Operations say what is new. With nothing new, nothing shows.'
        )
      ).toBeInTheDocument();
    });

    it('keeps the card chosen by a click anywhere on it', () => {
      const { container, unmount } = show();
      fireEvent.click(
        container.querySelectorAll('svg')[container.querySelectorAll('svg').length - 1]!
      );
      expect(card('Bell')).toBeChecked();
      expect(card('Counter')).not.toBeChecked();
      expect(stored()).toBe('bell');
      unmount();
      show();
      expect(card('Bell')).toBeChecked();
    });
  });
});
