import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { readAddress, readDatabase, readSettings, SettingsError } from './settings';

describe('readSettings', () => {
  it('defaults to 0.0.0.0:8080 under /', () =>
    expect(readSettings({})).toEqual({
      mode: 'demo',
      host: '0.0.0.0',
      port: 8080,
      basePath: '/',
      login: false,
    }));
  it.each([
    ['yes', true],
    ['no', false],
    ['', false],
  ])('reads BBUI_DEMO_LOGIN=%s', (value, login) =>
    expect(readSettings({ BBUI_DEMO_LOGIN: value })).toMatchObject({ mode: 'demo', login })
  );
  it('reads BBUI_LISTEN', () =>
    expect(readSettings({ BBUI_LISTEN: '127.0.0.1:8099' })).toMatchObject({
      host: '127.0.0.1',
      port: 8099,
    }));
  it('reads a bracketed IPv6 address', () =>
    expect(readSettings({ BBUI_LISTEN: '[::1]:8099' })).toMatchObject({ host: '::1', port: 8099 }));
  it.each(['8080', ':8080', 'h:', 'h:0', 'h:65536', 'h:80x'])('refuses BBUI_LISTEN=%s', (v) =>
    expect(() => readSettings({ BBUI_LISTEN: v })).toThrow(
      new SettingsError(`BBUI_LISTEN must be <host>:<port>, got "${v}"`)
    )
  );
  it('adds the trailing slash of a base path', () =>
    expect(readSettings({ BBUI_BASE_PATH: '/webui/bbui' }).basePath).toBe('/webui/bbui/'));
  it.each(['webui/bbui/', '/webui//bbui/', '/webui/../x/', '/./', '/a b/', '/webui/bbui/?x'])(
    'refuses BBUI_BASE_PATH=%s',
    (v) =>
      expect(() => readSettings({ BBUI_BASE_PATH: v })).toThrow(
        new SettingsError(`BBUI_BASE_PATH must be a path such as /webui/bbui/, got "${v}"`)
      )
  );
});

const live = { BBUI_MODE: 'live' };
const slurm = {
  ...live,
  BBUI_SLURMRESTD_API: 'http://127.0.0.1:6820',
  BBUI_SLURMRESTD_USER: 'bbui-reader',
  BBUI_SLURMRESTD_TOKEN_FILE: '/run/token',
};
const defaults = {
  mode: 'live',
  host: '0.0.0.0',
  port: 8080,
  basePath: '/',
  usersDir: '/etc/bluebanquise/webui',
  tools: {
    alertmanager: 'http://127.0.0.1:9093',
    prometheus: 'http://127.0.0.1:9090',
    loki: null,
    slurmrestd: null,
  },
  packsUrl: 'http://127.0.0.1/webui',
  database: { engine: 'sqlite', path: '/var/lib/bluebanquise-ui/bbui.db' },
  trustedProxies: null,
  service: null,
};

describe('BBUI_TRUSTED_PROXY', () => {
  const read = (listen: string, value?: string) => {
    const settings = readSettings({ ...live, BBUI_LISTEN: listen, BBUI_TRUSTED_PROXY: value });
    return settings.mode === 'live' ? settings.trustedProxies : undefined;
  };

  it.each(['127.0.0.1:8099', '127.0.0.2:8099', '[::1]:8099', 'localhost:8099'])(
    'is the loopback addresses when BBUI listens on %s',
    (listen) => {
      expect(read(listen)).toEqual(['127.0.0.0/8', '::1']);
      expect(read(listen, '')).toEqual(['127.0.0.0/8', '::1']);
    }
  );

  it.each(['0.0.0.0:8099', '[::]:8099', '10.0.0.5:8099', 'mg1:8099'])(
    'is not known when BBUI listens on %s',
    (listen) => expect(read(listen)).toBeNull()
  );

  it('takes addresses and ranges, IPv4 and IPv6', () =>
    expect(read('0.0.0.0:8099', '172.17.0.1, 10.0.0.0/8,2001:db8::/32 ,::1')).toEqual([
      '172.17.0.1',
      '10.0.0.0/8',
      '2001:db8::/32',
      '::1',
    ]));

  it.each([
    'apache',
    '172.17.0.1:80',
    '172.17.0',
    '10.0.0.0/33',
    '10.0.0.0/',
    '2001:db8::/129',
    'fe80::1%eth0',
    '::ffff:10.0.0.1',
    '10.0.0.1,',
    '10.0.0.1 10.0.0.2',
  ])('refuses "%s"', (value) =>
    expect(() => read('0.0.0.0:8099', value)).toThrow(
      new SettingsError(
        `BBUI_TRUSTED_PROXY must be IP addresses or ranges such as 172.17.0.1 or 10.0.0.0/8, separated by commas, got "${value}"`
      )
    )
  );

  // What connects to 127.0.0.2 comes from 127.0.0.1 too.
  it.each([
    ['127.0.0.1:8099', '172.17.0.1', '127.0.0.1'],
    ['127.0.0.1:8099', '::1', '127.0.0.1'],
    ['127.0.0.2:8099', '127.0.0.2', '127.0.0.1'],
    ['[::1]:8099', '127.0.0.1', '::1'],
    ['localhost:8099', '172.17.0.1', '127.0.0.1 or ::1'],
  ])('refuses, when BBUI listens on %s, "%s" without %s', (listen, value, needed) =>
    expect(() => read(listen, value)).toThrow(
      new SettingsError(
        `BBUI_TRUSTED_PROXY must have ${needed} when BBUI listens on ${listen.replace(':8099', '').replace(/[[\]]/g, '')}, got "${value}"`
      )
    )
  );

  it.each([
    ['127.0.0.1:8099', '127.0.0.1'],
    ['[::1]:8099', '::1'],
    ['localhost:8099', '::1'],
    ['localhost:8099', '127.0.0.0/8'],
  ])('takes, when BBUI listens on %s, "%s"', (listen, value) =>
    expect(read(listen, value)).toEqual([value])
  );
});

describe('readSettings, live mode', () => {
  it('is the demo by default, and reads none of the live settings then', () => {
    expect(readSettings({ BBUI_PROMETHEUS_API: 'nonsense', BBUI_DATABASE_URL: 'nope' })).toEqual({
      mode: 'demo',
      host: '0.0.0.0',
      port: 8080,
      basePath: '/',
      login: false,
    });
  });

  it('takes BBUI_DEMO_LOGIN=no, which changes nothing', () =>
    expect(readSettings({ ...live, BBUI_DEMO_LOGIN: 'no' })).toEqual(defaults));

  it('has the defaults of a live site', () => expect(readSettings(live)).toEqual(defaults));

  it('counts an empty variable as not set', () => {
    expect(readSettings({ BBUI_MODE: '' })).toMatchObject({ mode: 'demo' });
    const empty = {
      ...live,
      BBUI_USERS_DIR: '',
      BBUI_ALERTMANAGER_API: '',
      BBUI_PROMETHEUS_API: '',
      BBUI_LOKI_API: '',
      BBUI_SLURMRESTD_API: '',
      BBUI_PACKS_URL: '',
      BBUI_SERVICE_PASSWORD_FILE: '',
    };
    expect(readSettings(empty)).toEqual(defaults);
    expect(readSettings({ ...slurm, BBUI_SLURMRESTD_VERSION: '' })).toMatchObject({
      tools: { slurmrestd: { version: 'v0.0.46' } },
    });
    expect(() => readSettings({ ...slurm, BBUI_SLURMRESTD_USER: '' })).toThrow(
      'BBUI_SLURMRESTD_API needs BBUI_SLURMRESTD_USER'
    );
  });

  it('reads BBUI_USERS_DIR', () =>
    expect(readSettings({ ...live, BBUI_USERS_DIR: '/srv/users' })).toMatchObject({
      usersDir: '/srv/users',
    }));

  it('reads the address of each tool', () => {
    const settings = readSettings({
      ...live,
      BBUI_ALERTMANAGER_API: 'http://am:9093',
      BBUI_LOKI_API: 'http://loki:3100/',
    });
    expect(settings).toMatchObject({
      tools: { alertmanager: 'http://am:9093', loki: 'http://loki:3100' },
    });
  });

  it('keeps a path prefix, without its last slash', () => {
    const settings = readSettings({ ...live, BBUI_PROMETHEUS_API: 'https://mon/prom/' });
    expect(settings).toMatchObject({ tools: { prometheus: 'https://mon/prom' } });
  });

  it("reads the packs' address, without its last slash", () =>
    expect(readSettings({ ...live, BBUI_PACKS_URL: 'https://mgmt/webui/' })).toMatchObject({
      packsUrl: 'https://mgmt/webui',
    }));

  it("reads where the worker's password is, and does not open it", () =>
    expect(readSettings({ ...live, BBUI_SERVICE_PASSWORD_FILE: '/run/bbui' })).toMatchObject({
      service: { passwordFile: '/run/bbui' },
    }));

  it('reads slurmrestd whole', () => {
    expect(readSettings(slurm)).toMatchObject({
      tools: {
        slurmrestd: {
          url: 'http://127.0.0.1:6820',
          version: 'v0.0.46',
          user: 'bbui-reader',
          tokenFile: '/run/token',
        },
      },
    });
  });

  it.each([
    [{ BBUI_MODE: 'prod' }, 'BBUI_MODE must be demo or live, got "prod"'],
    [{ BBUI_DEMO_LOGIN: 'true' }, 'BBUI_DEMO_LOGIN must be yes or no, got "true"'],
    [{ ...live, BBUI_DEMO_LOGIN: 'true' }, 'BBUI_DEMO_LOGIN must be yes or no, got "true"'],
    [
      { ...live, BBUI_DEMO_LOGIN: 'yes' },
      'BBUI_DEMO_LOGIN is for the demo: a live site logs in with the accounts of the packs',
    ],
    [
      { ...live, BBUI_LOKI_API: 'ftp://loki' },
      'BBUI_LOKI_API must be an http or https URL, got "ftp://loki"',
    ],
    [
      { ...live, BBUI_LOKI_API: 'http://loki/?x=1' },
      'BBUI_LOKI_API must be an http or https URL, got "http://loki/?x=1"',
    ],
    [
      { ...live, BBUI_LOKI_API: 'http://loki/#x' },
      'BBUI_LOKI_API must be an http or https URL, got "http://loki/#x"',
    ],
    [
      { ...live, BBUI_ALERTMANAGER_API: 'am' },
      'BBUI_ALERTMANAGER_API must be an http or https URL, got "am"',
    ],
    [
      { ...live, BBUI_PACKS_URL: 'http://a:s3cret@mgmt/webui' },
      'BBUI_PACKS_URL must not carry a login',
    ],
    [
      { ...slurm, BBUI_SLURMRESTD_USER: undefined },
      'BBUI_SLURMRESTD_API needs BBUI_SLURMRESTD_USER',
    ],
    [
      { ...slurm, BBUI_SLURMRESTD_TOKEN_FILE: undefined },
      'BBUI_SLURMRESTD_API needs BBUI_SLURMRESTD_TOKEN_FILE',
    ],
    [
      { ...slurm, BBUI_SLURMRESTD_VERSION: '../x' },
      'BBUI_SLURMRESTD_VERSION must look like v0.0.46, got "../x"',
    ],
  ])('refuses %o', (env, message) => {
    expect(() => readSettings(env)).toThrow(new SettingsError(message));
  });

  it.each([
    'http://a:s3cret@loki',
    'http://s3cret@loki',
    'ftp://a:s3cret@loki',
    'http://a:s3cret@loki/?x=1',
    // Not a URL: a port that is not a number.
    'http://a:s3cret@loki:port',
    // No scheme: the URL parser takes "a" for one.
    'a:s3cret@loki',
    // The parser ends the host at the password's slash, question mark or hash, and finds no login.
    'http://a:12/s3cret@loki:3100',
    'http://a:12?s3cret@loki:3100',
    'http://a:12#s3cret@loki:3100',
    'http://a/s3cret@loki:3100',
  ])('never repeats a password written in a URL, as in %s', (value) => {
    expect(() => readSettings({ ...live, BBUI_LOKI_API: value })).toThrow(
      new SettingsError('BBUI_LOKI_API must not carry a login')
    );
  });
});

const shape = 'sqlite:/<path> or postgresql://<user>@<host>/<database>';

describe('readDatabase', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bbui-settings-'));
  afterAll(() => rmSync(dir, { recursive: true }));
  const fileWith = (content: string) => {
    const path = join(dir, 'url');
    writeFileSync(path, content);
    return path;
  };
  const sqlite = { engine: 'sqlite', path: '/var/lib/bluebanquise-ui/bbui.db' };

  it('is SQLite in the data directory by default', () => {
    expect(readDatabase({})).toEqual(sqlite);
    expect(readDatabase({ BBUI_DATABASE_URL: '', BBUI_DATABASE_URL_FILE: '' })).toEqual(sqlite);
  });

  it('reads the path of a SQLite file', () =>
    expect(readDatabase({ BBUI_DATABASE_URL: 'sqlite:/data/x.db' })).toEqual({
      engine: 'sqlite',
      path: '/data/x.db',
    }));

  it.each(['postgresql://bbui:p%40ss@db:5432/bbui?sslmode=verify-full', 'postgres://bbui@db/bbui'])(
    'keeps the PostgreSQL URL %s as given',
    (url) => expect(readDatabase({ BBUI_DATABASE_URL: url })).toEqual({ engine: 'postgresql', url })
  );

  it('is part of the live settings', () =>
    expect(readSettings({ ...live, BBUI_DATABASE_URL: 'sqlite:/data/x.db' })).toMatchObject({
      database: { engine: 'sqlite', path: '/data/x.db' },
    }));

  it.each([
    'sqlite:x.db',
    'sqlite:/data/',
    'sqlite://data/x.db',
    'sqlite::memory:',
    'postgresql://db/bbui',
    'postgresql://bbui@db',
    'postgresql:///bbui',
    'mysql://bbui:hunter2@db/bbui',
    'postgresql://bbui:hunter2@db:port/bbui',
  ])('refuses %s, without quoting it', (value) => {
    const message = `BBUI_DATABASE_URL must be ${shape}`;
    expect(() => readDatabase({ BBUI_DATABASE_URL: value })).toThrow(new SettingsError(message));
  });

  // As from an env file written on Windows: the file would be created under that name.
  it.each(['sqlite:/data/bbui.db\r', 'sqlite:/data/bbui.db\n', 'sqlite:/data/\n'])(
    'refuses %j, which ends with a line break',
    (value) =>
      expect(() => readDatabase({ BBUI_DATABASE_URL: value })).toThrow(
        new SettingsError(`BBUI_DATABASE_URL must be ${shape}`)
      )
  );

  // The parser takes `hunter2` for the host: a message about the database would show it.
  it.each([
    'postgresql://bbui:a@hunter2/b@db:5432/bbui',
    'postgresql://bbui:a@hunter2/b?@db:5432/bbui',
    'postgresql://bbui:a@hunter2/b#@db:5432/bbui',
  ])('refuses %s, whose password is not encoded', (value) => {
    const refused =
      'has an "@" after the host: write it as %40, and "/", "?" and "#" as %2F, %3F and %23 in a password';
    expect(() => readDatabase({ BBUI_DATABASE_URL: value })).toThrow(
      new SettingsError(`BBUI_DATABASE_URL ${refused}`)
    );
    expect(() => readDatabase({ BBUI_DATABASE_URL_FILE: fileWith(value) })).toThrow(
      new SettingsError(`BBUI_DATABASE_URL_FILE ${refused}`)
    );
  });

  it('reads the URL from a file, without its line feed', () =>
    expect(
      readDatabase({ BBUI_DATABASE_URL_FILE: fileWith('postgresql://bbui:s@db/bbui\n') })
    ).toEqual({ engine: 'postgresql', url: 'postgresql://bbui:s@db/bbui' }));

  it('refuses the URL and the file together', () =>
    expect(() =>
      readDatabase({ BBUI_DATABASE_URL: 'sqlite:/x.db', BBUI_DATABASE_URL_FILE: '/run/url' })
    ).toThrow(new SettingsError('set BBUI_DATABASE_URL or BBUI_DATABASE_URL_FILE, not both')));

  it('names a file that it cannot read', () => {
    const path = join(dir, 'none');
    expect(() => readDatabase({ BBUI_DATABASE_URL_FILE: path })).toThrow(
      new SettingsError(`cannot read BBUI_DATABASE_URL_FILE (${path}): ENOENT`)
    );
  });

  it.each(['mysql://bbui:hunter2@db/bbui\n', ''])(
    'refuses a file that holds %j, without quoting it',
    (content) =>
      expect(() => readDatabase({ BBUI_DATABASE_URL_FILE: fileWith(content) })).toThrow(
        new SettingsError(`BBUI_DATABASE_URL_FILE must hold ${shape}`)
      )
  );
});

describe('readAddress', () => {
  it('reads the address alone, whatever the rest says', () =>
    expect(
      readAddress({
        BBUI_MODE: 'prod',
        BBUI_LOKI_API: 'ftp://loki',
        BBUI_LISTEN: '127.0.0.1:8099',
        BBUI_BASE_PATH: '/bbui',
      })
    ).toEqual({ host: '127.0.0.1', port: 8099, basePath: '/bbui/' }));
});
