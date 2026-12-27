import type { IncomingMessage } from 'node:http';
import { createRanges, plainAddress } from '../addresses';

/**
 * Gives the address that the failed logins of a request count for. For a request of the trusted
 * proxy, the last entry of X-Forwarded-For, the only one that the proxy wrote: the client can write
 * any other. null when that is no address: the proxy names nobody, and to count its own address would
 * let one client lock all of them out. For any other request, the address it comes from.
 */
export function createClientOf(
  trusted: readonly string[],
  log: (line: string) => void
): (req: IncomingMessage) => string | null {
  const isTrusted = createRanges(trusted);
  let said = false;
  return (req) => {
    // None once the connection is gone: nobody will read the answer.
    const peer = plainAddress(req.socket.remoteAddress ?? '');
    if (peer === null) return null;
    // Node joins the headers of that name with a comma, in their order.
    const forwarded = req.headers['x-forwarded-for']?.toString();
    if (isTrusted(peer)) return plainAddress((forwarded ?? '').split(',').at(-1)!.trim());
    if (forwarded !== undefined && !said) {
      said = true;
      log(
        `X-Forwarded-For of ${peer} ignored: BBUI_TRUSTED_PROXY does not have this address. If it is your proxy, all its clients count as one for failed logins`
      );
    }
    return peer;
  };
}
