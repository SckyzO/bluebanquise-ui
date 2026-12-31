import { createContext } from 'react';

/** What the banner has already told a screen reader, and still says. The shell keeps it. */
export const SaidContext = createContext<Set<string> | null>(null);
