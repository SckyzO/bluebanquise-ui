// The console log of a host, as `GET /api/hosts/<host>/console` of the Operation pack answers the
// first call (lib/common.py read_console): the whole log, `reset` true.
import type { OperationConsole } from '../../data/wire';
import type { SimHost } from '../world';

// The log of a host is one file, and keeps its inode until it is rotated.
const INODE = 1;

export function consoleWire(h: SimHost): OperationConsole {
  // Lines end with a new line, but the last one: a login prompt waits for its user.
  const text = h.console.join('\n');
  return { offset: new TextEncoder().encode(text).length, inode: INODE, reset: true, text };
}
