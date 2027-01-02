import type { KeyboardEvent } from 'react';

/** Whether this Enter ends a word of an input method; Safari sends it late, with the key code 229. */
export const endsWord = (e: KeyboardEvent) => e.nativeEvent.isComposing || e.keyCode === 229;
