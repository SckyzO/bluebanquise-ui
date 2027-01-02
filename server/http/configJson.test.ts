import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { chooseTemplate, configEnv, renderTemplate } from './configJson';

// Expected values come from nginx's own envsubst, run with the start script's variable list.
const env = {
  BBUI_A: 'va',
  BBUI_Ax: 'long',
  BBUI_EMPTY: '',
  BBUI_Q: 'a"b$c\\d',
  BBUI_R: '${BBUI_A}',
  HOME: '/home/node',
};

describe('renderTemplate', () => {
  it.each([
    ['${BBUI_A}', 'va'],
    ['$BBUI_A', 'va'],
    ['${BBUI_UNSET}', '${BBUI_UNSET}'],
    ['$BBUI_UNSET', '$BBUI_UNSET'],
    ['${HOME}', '${HOME}'],
    ['$${BBUI_A}', '$va'],
    ['${BBUI_A}x$BBUI_Ax', 'vaxlong'],
    ['$BBUI_Ay', '$BBUI_Ay'],
    ['${BBUI_EMPTY}', ''],
    ['$ {BBUI_A}', '$ {BBUI_A}'],
    ['${BBUI_A:-z}', '${BBUI_A:-z}'],
    ['\\${BBUI_A}', '\\va'],
    ['${bbui_a}', '${bbui_a}'],
    ['${BBUI_Q}', 'a"b$c\\d'],
    ['$BBUI_A-$BBUI_A', 'va-va'],
    ['${BBUI_A}${BBUI_A}', 'vava'],
    ['[${BBUI_R}]', '[${BBUI_A}]'],
    ['{\n}', '{\n}'],
  ])('renders %j as nginx did', (template, expected) =>
    expect(renderTemplate(template, env)).toBe(expected)
  );

  it("renders the shipped template with the demo's defaults", () => {
    const template = readFileSync(
      new URL('../../docker/config.json.template', import.meta.url),
      'utf8'
    );
    const rendered = renderTemplate(template, configEnv('demo', {}));
    expect(JSON.parse(rendered)).toEqual({
      clusterName: 'atlas',
      links: {
        grafana: 'http://mg1:3000/d/bb-node/node',
        explore: 'http://mg1:3000/explore',
        alertmanager: 'http://mg1:9093',
        prometheus: 'http://mg1:9090',
        thanos: 'http://mg1:10902',
      },
      wikiUrl: '',
      slurm: { partitionsLayout: 'auto', partitionsCardsMax: '4' },
      hosts: { verdictColor: 'risk' },
      nodeMapStyle: { preset: 'bluebanquise' },
    });
  });
});

describe('configEnv', () => {
  const template = '${BBUI_CLUSTER_NAME}|${BBUI_GRAFANA_URL}|${BBUI_OTHER}|${HOME}';

  it("gives the demo its defaults, under the caller's variables", () => {
    expect(renderTemplate(template, configEnv('demo', {}))).toBe(
      'atlas|http://mg1:3000/d/bb-node/node|${BBUI_OTHER}|${HOME}'
    );
    // Set to nothing is set: it stays empty.
    const set = { BBUI_CLUSTER_NAME: 'x', BBUI_GRAFANA_URL: '' };
    expect(renderTemplate(template, configEnv('demo', set))).toBe('x||${BBUI_OTHER}|${HOME}');
  });

  it("empties what a live site does not set, with none of the demo's defaults", () => {
    expect(renderTemplate(template, configEnv('live', { BBUI_CLUSTER_NAME: 'x' }))).toBe(
      'x||${BBUI_OTHER}|${HOME}'
    );
    const shipped = readFileSync(
      new URL('../../docker/config.json.template', import.meta.url),
      'utf8'
    );
    expect(JSON.parse(renderTemplate(shipped, configEnv('live', {})))).toEqual({
      clusterName: '',
      links: { grafana: '', explore: '', alertmanager: '', prometheus: '', thanos: '' },
      wikiUrl: '',
      slurm: { partitionsLayout: '', partitionsCardsMax: '' },
      hosts: { verdictColor: '' },
      nodeMapStyle: { preset: '' },
    });
  });
});

describe('chooseTemplate', () => {
  const paths = { mounted: 'M', legacy: 'L', builtIn: 'B' };
  it('falls back to the built-in template', () =>
    expect(chooseTemplate(paths, () => false)).toEqual({ path: 'B', legacy: false }));
  it('uses the legacy nginx mount when it is the only one', () =>
    expect(chooseTemplate(paths, (p) => p === 'L')).toEqual({ path: 'L', legacy: true }));
  it('prefers the mounted template over the legacy one', () =>
    expect(chooseTemplate(paths, () => true)).toEqual({ path: 'M', legacy: false }));
});
