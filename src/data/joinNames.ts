/** Names in a sentence: "Probe now, End maintenance and Resume", "alice and mlefevre". */
export function joinNames(names: string[]): string {
  return names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}
