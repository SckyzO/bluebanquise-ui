import { describe, expect, it } from 'vitest';
import { readSettings, SettingsError } from './settings';

describe('readSettings', () => {
  it('defaults to 0.0.0.0:8080 under /', () =>
    expect(readSettings({})).toEqual({ host: '0.0.0.0', port: 8080, basePath: '/' }));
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
