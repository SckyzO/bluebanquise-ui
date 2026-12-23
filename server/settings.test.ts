import { describe, expect, it } from 'vitest';
import { readAddress, readSettings, SettingsError } from './settings';

describe('readSettings', () => {
  it('defaults to 0.0.0.0:8080 under /', () =>
    expect(readSettings({})).toEqual({
      mode: 'demo',
      host: '0.0.0.0',
      port: 8080,
      basePath: '/',
    }));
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
};

describe('readSettings, live mode', () => {
  it('is the demo by default, and reads none of the live settings then', () => {
    expect(readSettings({ BBUI_PROMETHEUS_API: 'nonsense' })).toEqual({
      mode: 'demo',
      host: '0.0.0.0',
      port: 8080,
      basePath: '/',
    });
  });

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
