import type { IncomingMessage } from 'node:http';
import { createRanges, plainAddress } from '../addresses';

/**
 * Gives the address that the failed logins of a request count for. For a request of the trusted
 * proxy, the last entry of X-Forwarded-For, the only one that the proxy wrote: the client can write
 * any other. When that is no address, null as long as this proxy has named nobody: to count its own
 * address would let one client lock all of them out. Once it has named one, its own address: a client
 * can have an old Apache leave the header out, which must not lift the limit. For any other request,
 * the address it comes from.
 */
export function createClientOf(
  trusted: readonly string[],
  log: (line: string) => void
): (req: IncomingMessage) => string | null {
  const isTrusted = createRanges(trusted);
  // The trusted peers that have given an address. Without a bound: each took a connection from an
  // address that the site trusts, and is a few bytes.
  const named = new Set<string>();
  let said = false;
  return (req) => {
    // None once the connection is gone: nobody will read the answer.
    const peer = plainAddress(req.socket.remoteAddress ?? '');
    if (peer === null) return null;
    // Node joins the headers of that name with a comma, in their order.
    const forwarded = req.headers['x-forwarded-for']?.toString();
    if (isTrusted(peer)) {
      const client = plainAddress((forwarded ?? '').split(',').at(-1)!.trim());
      if (client !== null) named.add(peer);
      return client ?? (named.has(peer) ? peer : null);
    }
    if (forwarded !== undefined && !said) {
      said = true;
      log(
        `X-Forwarded-For of ${peer} ignored: BBUI_TRUSTED_PROXY does not have this address. If it is your proxy, all its clients count as one for failed logins`
      );
    }
    return peer;
  };
}
