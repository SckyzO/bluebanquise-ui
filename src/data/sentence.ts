/** The text with a full stop, when it has none. */
export const sentence = (text: string): string => (/[.!?]$/.test(text) ? text : `${text}.`);
