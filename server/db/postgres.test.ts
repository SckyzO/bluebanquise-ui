import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConnectionOptions } from 'node:tls';
import { Client, DatabaseError } from 'pg';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Outage } from './database';
import { asOutage, readConnection } from './postgres';

const base = 'postgresql://bbui:hush%2Fhush@db.example.org/bbui';

describe('readConnection', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'bbui-tls-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function file(name: string): string {
    const path = join(dir, name);
    writeFileSync(path, `the text of ${name}`);
    return path;
  }

  /** What a new client of the pool would use, the files gone. The types of `pg` say less. */
  function clientOf(query: string) {
    const connection = readConnection(base + query);
    rmSync(dir, { recursive: true });
    return new Client({ ...connection }) as unknown as {
      ssl: boolean | ConnectionOptions;
      sslNegotiation: string;
      password: string;
      connectionParameters: { application_name?: string };
    };
  }

  it('reads the certificate of the server once', () => {
    const ca = file('ca.pem');
    const client = clientOf(`?sslmode=verify-full&sslrootcert=${ca}&application_name=bbui`);
    expect(client.ssl).toEqual({ ca: 'the text of ca.pem' });
    expect(client.connectionParameters.application_name).toBe('bbui');
    expect(client.password).toBe('hush/hush');
  });

  it('reads the certificate and the key of BBUI once', () => {
    const [cert, key] = [file('bbui.pem'), file('bbui.key')];
    const { ssl } = clientOf(`?sslmode=verify-full&sslcert=${cert}&sslkey=${key}`);
    expect(ssl).toHaveProperty('cert', 'the text of bbui.pem');
    // `pg` hides the key from a copy of the object.
    expect(ssl).toHaveProperty('key', 'the text of bbui.key');
  });

  it('keeps what uselibpqcompat makes of sslmode', () => {
    const ca = file('ca.pem');
    const { ssl } = clientOf(`?uselibpqcompat=true&sslmode=verify-ca&sslrootcert=${ca}`);
    expect(ssl).toEqual({
      ca: 'the text of ca.pem',
      checkServerIdentity: expect.any(Function) as unknown,
    });
  });

  it.each<[string, boolean | ConnectionOptions, string]>([
    ['', false, 'postgres'],
    ['?application_name=bbui', false, 'postgres'],
    ['?sslmode=disable', false, 'postgres'],
    ['?sslmode=no-verify', { rejectUnauthorized: false }, 'postgres'],
    ['?sslmode=verify-full', {}, 'postgres'],
    ['?ssl=true', true, 'postgres'],
    ['?sslnegotiation=direct', true, 'direct'],
  ])('keeps the meaning of "%s"', (query, ssl, sslNegotiation) => {
    const client = clientOf(query);
    expect(client.ssl).toEqual(ssl);
    expect(client.sslNegotiation).toBe(sslNegotiation);
  });

  it.each([
    ['', ''],
    ['?', '?'],
    ['?application_name=a%20b&options=50%', '?application_name=a%20b&options=50%'],
    ['?a=%7E+x&sslmode=disable&b=50%&&c', '?a=%7E+x&b=50%&&c'],
    // Left there, "ssl" or "sslnegotiation" would replace the settings, the certificate with them.
    ['?ssl=1&sslnegotiation=postgres&uselibpqcompat=true&sslmode=disable&a=1', '?a=1'],
    ['?ssl%6Dode=disable&a=1', '?a=1'],
    // A URL cut in two lines: its parser drops the line break.
    ['?a=1&\nsslmode=disable', '?a=1'],
    // Nobody reads what follows the "#", which must not join the query.
    ['?a=1&sslmode=disable#&host=elsewhere', '?a=1#&host=elsewhere'],
  ])('takes the TLS parameters out of "%s" and nothing else', (query, left) => {
    expect(readConnection(base + query).connectionString).toBe(base + left);
  });
});

describe('asOutage', () => {
  const answer = (code?: string) =>
    Object.assign(new DatabaseError('no\n  luck', 0, 'error'), { code });

  it.each([
    ['08006', 'a connection that failed'],
    ['28P01', 'a password that changed'],
    ['3D000', 'a database that has gone'],
    ['53300', 'too many connections'],
    ['57P01', 'a server that stops'],
    ['58030', 'a disk that fails'],
    ['XX000', 'a fault of the server'],
    ['25006', 'a standby, which is read-only'],
    ['25P03', 'a session closed for its silence'],
    ['25P04', 'a session closed for its long transaction'],
    ['55P03', 'a lock that somebody keeps'],
  ])('%s is one: %s', (code) => {
    const outage = asOutage(answer(code));
    expect(outage).toBeInstanceOf(Outage);
    expect((outage as Outage).message).toBe('no luck');
  });

  it.each(['22P02', '23505', '25P02', '40001', '42P01'])('%s is a refusal', (code) => {
    const error = answer(code);
    expect(asOutage(error)).toBe(error);
  });

  it.each([
    ['no answer', new Error('Query read timeout'), 'Query read timeout'],
    // Five letters, as an SQLSTATE.
    [
      'an error of the socket',
      Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }),
      'write EPIPE',
    ],
    [
      'one with no message',
      Object.assign(new AggregateError([]), { code: 'ECONNREFUSED' }),
      'ECONNREFUSED',
    ],
    ['an answer with no SQLSTATE', answer(), 'no luck'],
  ])('%s is one', (_, error, message) => {
    const outage = asOutage(error);
    expect(outage).toBeInstanceOf(Outage);
    expect((outage as Outage).message).toBe(message);
  });

  it('a value that pg cannot write is a refusal', () => {
    const error = new TypeError('Converting circular structure to JSON');
    expect(asOutage(error)).toBe(error);
  });
});
