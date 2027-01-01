// Test helpers: the word of the services, and the window that it opens.
import { fireEvent, screen, within } from '@testing-library/react';

const WORD = /services? OK$|^Checking the services$|^Services not known$/;
export const servicesWord = () => screen.getByRole('button', { name: WORD });
/** The window, opened by a click when it is not. */
export function servicesWindow(): HTMLElement {
  const open = screen.queryByRole('dialog', { name: 'Services' });
  if (open !== null) return open;
  fireEvent.click(servicesWord());
  return screen.getByRole('dialog', { name: 'Services' });
}
const servicesList = () => within(servicesWindow()).getByRole('list', { name: 'Services' });
export const serviceRows = () => within(servicesList()).getAllByRole('listitem');
/** The line of a service, by its name. */
export const serviceRow = (name: string): HTMLElement =>
  serviceRows().find((row) => within(row).queryByText(name, { exact: true }) !== null)!;
/** The marks of its last 24 hours. */
export const serviceMarks = (name: string) => within(serviceRow(name)).getByRole('img');
