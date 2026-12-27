import { createContext } from 'react';

/**
 * Logs the reader out and shows the page that says so, or resolves with false: they are still logged
 * in. null in the demo, which has no login.
 */
export const LogOutContext = createContext<(() => Promise<boolean>) | null>(null);
