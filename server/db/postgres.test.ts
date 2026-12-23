import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConnectionOptions } from 'node:tls';
import { Client } from 'pg';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readConnection } from './postgres';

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
