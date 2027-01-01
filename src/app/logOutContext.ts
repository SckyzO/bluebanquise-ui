import { createContext } from 'react';

/**
 * Logs the reader out: a page that says so takes the place of the app. null in the demo
 * that opens without its login page.
 */
export const LogOutContext = createContext<(() => Promise<void>) | null>(null);
