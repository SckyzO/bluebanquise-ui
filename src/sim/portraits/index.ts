import bear from './bear.svg?inline';
import fox from './fox.svg?inline';
import penguin from './penguin.svg?inline';
import walrus from './walrus.svg?inline';

/** The portrait of each account of the demo, drawn for it, by user name: a `data:` address. */
export const PORTRAITS: ReadonlyMap<string, string> = new Map([
  ['jdoe', penguin],
  ['alice', fox],
  ['mlefevre', bear],
  ['guest', walrus],
]);
