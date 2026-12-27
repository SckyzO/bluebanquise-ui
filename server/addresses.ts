import { BlockList, isIP, isIPv4 } from 'node:net';

/** The addresses of the machine itself. */
export const LOOPBACK: readonly string[] = ['127.0.0.0/8', '::1'];

/** An IP address or a CIDR range. IPv4 is written as IPv4, and no zone goes with an address. */
export function isRange(text: string): boolean {
  const [address = '', prefix, ...more] = text.split('/');
  const version = isIP(address);
  if (version === 0 || more.length > 0 || address.includes('%') || /^::ffff:/i.test(address)) {
    return false;
  }
  return (
    prefix === undefined || (/^\d{1,3}$/.test(prefix) && +prefix <= (version === 4 ? 32 : 128))
  );
}

/**
 * An address in one form only, IPv4 in IPv6 as IPv4 and without the zone, which may be of any
 * length. null for a text that is no address.
 */
export function plainAddress(text: string): string | null {
  if (isIP(text) === 0) return null;
  const address = text.replace(/%.*/s, '').replace(/^::ffff:(?=\d+\.)/i, '');
  return copied(address.toLowerCase());
}

// A part of a string keeps the whole of it in memory: here a header of up to 16 KiB, for as long as
// the address is followed.
const copied = (text: string) => Buffer.from(text).toString();

/** Whether an address, as `plainAddress` gives it, is in one of `ranges`. */
export function createRanges(ranges: readonly string[]): (address: string) => boolean {
  const list = new BlockList();
  const family = (address: string) => (isIPv4(address) ? 'ipv4' : 'ipv6');
  for (const range of ranges) {
    const [address = '', prefix] = range.split('/');
    if (prefix === undefined) list.addAddress(address, family(address));
    else list.addSubnet(address, Number(prefix), family(address));
  }
  return (address) => list.check(address, family(address));
}
