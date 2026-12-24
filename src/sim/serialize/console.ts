// The console log of a host, as `GET /api/hosts/<host>/console` of the Operation pack answers it
// (lib/common.py read_console): the log, `reset` true, to the first call, then what was written
// since the `offset` of the last answer.
import type { OperationConsole } from '../../data/wire';
import type { SimHost } from '../world';

// The log of a host is one file, and keeps its inode until it is rotated.
const INODE = 1;

/**
 * The console of a host since the `offset` and `inode` of an answer. The whole log, as far back as
 * it is kept, without them, for another log, and for an offset this one does not hold: past its
 * end, or before the lines the cap has dropped, where the reader would miss some.
 */
export function consoleWire(
  h: SimHost,
  since?: { offset: number; inode: number }
): OperationConsole {
  // Lines end with a new line, but the last one: a login prompt waits for its user.
  const text = h.console.join('\n');
  // Offsets count bytes, and a character may take several.
  const bytes = new TextEncoder().encode(text);
  const offset = h.consoleDropped + bytes.length;
  if (
    since === undefined ||
    since.inode !== INODE ||
    since.offset > offset ||
    since.offset < h.consoleDropped
  ) {
    return { offset, inode: INODE, reset: true, text };
  }
  const added = new TextDecoder().decode(bytes.subarray(since.offset - h.consoleDropped));
  return { offset, inode: INODE, reset: false, text: added };
}
