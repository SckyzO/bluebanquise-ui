/** The choices of a list of names, after the one that keeps them all. */
export const everyOption = (label: string, values: string[]) => [
  { value: '', label },
  ...values.map((value) => ({ value, label: value })),
];
