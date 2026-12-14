import { createContext, useContext } from 'react';

export type CustomizerContextValue = {
  /** Opens the Customize drawer of the top bar. */
  openCustomizer: () => void;
};

// A page rendered without the Shell has no drawer to open: asking for it is a mistake.
const OUTSIDE: CustomizerContextValue = {
  openCustomizer: () => {
    throw new Error('useCustomizer needs the Shell, which holds the Customize drawer');
  },
};

export const CustomizerContext = createContext<CustomizerContextValue>(OUTSIDE);

export function useCustomizer(): CustomizerContextValue {
  return useContext(CustomizerContext);
}
