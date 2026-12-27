import type { IncomingMessage } from 'node:http';
import { beforeEach, describe, expect, it } from 'vitest';
import { LOOPBACK } from '../addresses';
import { createClientOf } from './client';

const APACHE = '172.17.0.1';
let log: string[];
beforeEach(() => void (log = []));

const from = (peer: string | undefined, forwarded?: string) =>
  ({
    socket: { remoteAddress: peer },
    headers: forwarded === undefined ? {} : { 'x-forwarded-for': forwarded },
  }) as unknown as IncomingMessage;
const clientOf = (trusted: readonly string[]) => createClientOf(trusted, (line) => log.push(line));

describe('a request of a trusted proxy', () => {
  it.each([
    ['the only entry', '192.0.2.10', '192.0.2.10'],
    ['the last one, the proxy’s own', '203.0.113.9, 192.0.2.10', '192.0.2.10'],
    ['the last one with no space', '1.1.1.1,2.2.2.2,192.0.2.10', '192.0.2.10'],
    ['IPv6', '1.1.1.1, 2001:db8::10', '2001:db8::10'],
    ['IPv4 written in IPv6', '::ffff:192.0.2.10', '192.0.2.10'],
    ['IPv6 in capitals', '2001:DB8::10', '2001:db8::10'],
    ['IPv6 with its zone, which may be of any length', 'fe80::1%eth0', 'fe80::1'],
  ])('is of the client in X-Forwarded-For: %s', (_, header, client) => {
    expect(clientOf([APACHE])(from(APACHE, header))).toBe(client);
  });

  it.each([
    ['no header', undefined],
    ['an empty one', ''],
    ['an empty last entry', '192.0.2.10, '],
    ['a last entry that is a name', '192.0.2.10, unknown'],
    ['a last entry with a port', '192.0.2.10:51234'],
  ])('is of no known client with %s', (_, header) => {
    expect(clientOf([APACHE])(from(APACHE, header))).toBeNull();
    expect(log).toEqual([]);
  });

  // `Connection: X-Forwarded-For` of the client has some older Apaches, such as 2.4.53, leave the
  // header out.
  it('is of the proxy itself with none, once the proxy has named a client', () => {
    const client = clientOf([APACHE]);
    expect(client(from(APACHE))).toBeNull();
    expect(client(from(APACHE, '192.0.2.10'))).toBe('192.0.2.10');
    expect(client(from(APACHE))).toBe(APACHE);
    expect(client(from(APACHE, '192.0.2.10, unknown'))).toBe(APACHE);
    expect(client(from(APACHE, '192.0.2.20'))).toBe('192.0.2.20');
  });

  it('is of no known client with none from a proxy that names nobody, whatever another does', () => {
    const client = clientOf([APACHE, '172.17.0.2']);
    expect(client(from('172.17.0.2', '192.0.2.10'))).toBe('192.0.2.10');
    expect(client(from(APACHE))).toBeNull();
    expect(client(from('172.17.0.2'))).toBe('172.17.0.2');
  });

  it.each([
    [['127.0.0.1'], '::ffff:127.0.0.1'],
    [LOOPBACK, '127.0.0.1'],
    [LOOPBACK, '127.8.8.8'],
    [LOOPBACK, '::1'],
    [['172.16.0.0/12'], '172.31.0.1'],
    [['2001:db8::/32'], '2001:db8:1::1'],
    [['0.0.0.0/0'], '10.1.2.3'],
  ])('is one of %s from %s', (trusted, peer) => {
    expect(clientOf(trusted)(from(peer, '192.0.2.10'))).toBe('192.0.2.10');
  });
});

describe('a request of anyone else', () => {
  it('is of the address it comes from, whatever its header says', () => {
    const client = clientOf([APACHE]);
    expect(client(from('10.0.0.1'))).toBe('10.0.0.1');
    expect(client(from('::ffff:10.0.0.1', '192.0.2.10'))).toBe('10.0.0.1');
    expect(clientOf(LOOPBACK)(from('172.17.0.1', '192.0.2.10'))).toBe('172.17.0.1');
  });

  it('says once that a header was ignored, and whose', () => {
    const client = clientOf(LOOPBACK);
    client(from('10.0.0.1'));
    expect(log).toEqual([]);
    client(from('172.18.0.1', '192.0.2.10'));
    client(from('172.18.0.2', '192.0.2.10'));
    expect(log).toEqual([
      'X-Forwarded-For of 172.18.0.1 ignored: BBUI_TRUSTED_PROXY does not have this address. If it is your proxy, all its clients count as one for failed logins',
    ]);
  });
});

it('gives no client once the connection is gone', () => {
  expect(clientOf(LOOPBACK)(from(undefined))).toBeNull();
});
