// Test helpers: the counter of the news, and the window that it opens.
import { fireEvent, screen } from '@testing-library/react';

const COUNTER = /^\d[\d\u00a0]* new$|^News not known$/;
export const queryCounter = () => screen.queryByRole('button', { name: COUNTER });
export const newsCounter = () => screen.getByRole('button', { name: COUNTER });
const TITLE = /^New (since|in the last 24 hours)/;
export const queryNews = () => screen.queryByRole('dialog', { name: TITLE });
/** The window, opened by a click when it is not. */
export function newsWindow(): HTMLElement {
  if (queryNews() === null) fireEvent.click(newsCounter());
  return screen.getByRole('dialog', { name: TITLE });
}
