// The cases of docs.mjs and site.sh, each on a small tree made in a temporary directory. make test-docs
// runs them before it checks the repository, so that the checkers cannot stop checking unnoticed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';

const script = join(import.meta.dirname, 'docs.mjs');
const roots = [];
after(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));

// Put together: written out, the addresses and the paths of pages that only the cases have would
// fail the check of this very file.
const site = (rest) => ['https://sckyzo.github.io', 'bluebanquise-ui', rest].join('/');
const page = (rest) => ['wiki', rest].join('/');

const variables = page('configure/variables.md');
const settings = 'server/settings.ts';
const configJson = 'server/http/configJson.ts';
const toml = 'zensical.toml';
const spec = 'tests/pictures/pictures.spec.ts';

/** A zensical.toml whose nav has these pages, one a line from the second. */
const nav = (...pages) =>
  [
    'nav = [',
    ...pages.map((name) => `  { "Part" = ["${name}"] },`),
    ']',
    '# Defaults of Zensical 0.1.8.',
  ].join('\n');

/** A tree that passes, with `files` written over it (null removes one). */
function tree(files = {}) {
  return {
    'README.md': 'A UI.\n',
    'package.json': '{ "version": "1.2.0" }\n',
    'CHANGELOG.md': '# Changelog\n\n## 1.2.0 (2026-12-29)\n\n## 1.1.0 (2026-12-12)\n',
    Makefile: 'DOCS_IMAGE := zensical/zensical:0.1.8@sha256:0a\n',
    [page('index.md')]: '# Home\n',
    [variables]: '# All the variables\n\n`BBUI_MODE` and `BBUI_GRAFANA_URL`.\n',
    [settings]: 'const mode = env.BBUI_MODE;\n',
    [configJson]: "export const DEMO_ENV = { BBUI_GRAFANA_URL: '' };\n",
    ...files,
  };
}

/** Runs the check on a tree, its files listed on standard input as git ls-files -z lists them. */
function check(files, list) {
  const root = mkdtempSync(join(tmpdir(), 'docs-'));
  roots.push(root);
  const names = Object.keys(files).filter((name) => files[name] !== null);
  // A tree that says nothing of the nav has all its pages in it.
  if (files[toml] === undefined) {
    const pages = names.filter((name) => /^wiki\/.*\.md$/.test(name));
    files = { ...files, [toml]: nav(...pages.map((name) => name.slice('wiki/'.length))) };
    names.push(toml);
  }
  for (const name of names) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), files[name]);
  }
  const input = (list ?? names).map((name) => `${name}\0`).join('');
  const run = spawnSync(process.execPath, [script, root], { input, encoding: 'utf8' });
  return { status: run.status, out: run.stdout + run.stderr };
}

function passes(files, list) {
  const { status, out } = check(files, list);
  assert.equal(status, 0, out);
}

/** The check exits 1 and prints one FAIL line, for `where` (a file and a line). */
function fails(files, where, reason, list) {
  const { status, out } = check(files, list);
  assert.equal(status, 1, out);
  const lines = out.split('\n').filter((line) => line.startsWith('FAIL: '));
  assert.equal(lines.length, 1, out);
  assert.ok(lines[0].startsWith(`FAIL: ${where}: `), out);
  assert.match(lines[0], reason);
}

const guide = tree({
  [page('install/index.md')]: '# Install\n',
  [page('install/start.md')]: [
    '# Start the server',
    '## With `BBUI_MODE=live`, _really_?',
    '## Logs',
    '## Logs',
    '## Old name {#kept}',
    '## The \\_one\\_ set',
  ].join('\n'),
});

test('passes addresses and paths of pages and headings that exist', () => {
  const links = [
    site(''),
    `(${site('install/')}).`,
    `<${site('install/start/#with-bbui_modelive-really')}>`,
    site('install/start#logs_1'),
    site('install/start/#the-_one_-set'),
    `[x](${page('install/start.md#kept')})`,
    `../${page('install/start.md#logs')}.`,
    `https://github.com/SckyzO/bluebanquise-ui/blob/main/${page('install/start.md')}`,
    'https://github.com/example/other/blob/main/' + page('nowhere.md'),
  ];
  passes({ ...guide, 'README.md': links.join('\n') });
});

test('passes the first page of the demo, and no other of its pages', () => {
  passes({ ...guide, 'README.md': `<${site('demo/')}> or ${site('demo/?director=1')}\n` });
  fails({ ...guide, 'README.md': site('demo/hosts/c017') }, 'README.md:1', /c017/);
  fails({ ...guide, 'README.md': site('demo') }, 'README.md:1', /demo/);
});

test('fails on a dead address', () => {
  fails({ ...guide, 'README.md': `A UI.\n${site('install/nowhere/')}\n` }, 'README.md:2', /nowhere/);
});

test('fails on a path that does not exist', () => {
  fails({ ...guide, 'CLAUDE.md': `See ${page('nowhere.md')}.\n` }, 'CLAUDE.md:1', /nowhere/);
});

// The pictures are not in git: the views that make docs-pictures takes say which ones there are.
const views = {
  [spec]: "const VIEWS = {\n  'readme/overview': {\n    open: at('/hosts/c017'),\n  },\n};\n",
};

test('passes the pictures of the site that make docs-pictures takes', () => {
  const picture = (theme) => site(`images/readme/overview-${theme}.png`);
  const source = `<source media="(prefers-color-scheme: dark)" srcset="${picture('dark')}">`;
  passes(tree({ ...views, 'README.md': `${source}\n<img src="${picture('light')}">\n` }));
});

for (const name of ['readme/overview.png', 'readme/overview-blue.png', 'readme/host-light.png']) {
  test(`fails on the picture ${name}, which no view takes`, () => {
    const files = tree({ ...views, 'README.md': site(`images/${name}`) });
    fails(files, 'README.md:1', /pictures\.spec\.ts/);
  });
}

test('fails on a picture when the views are gone', () => {
  fails(tree({ 'README.md': site('images/readme/overview-light.png') }), 'README.md:1', /pictures/);
});

for (const anchor of ['nowhere', 'logs_2', 'old-name']) {
  test(`fails on the anchor #${anchor}, which no heading has`, () => {
    const link = site(`install/start/#${anchor}`);
    fails({ ...guide, 'README.md': link }, 'README.md:1', new RegExp(`#${anchor}`));
  });
}

test('takes no heading from a fenced block or a comment', () => {
  const body = [
    ...['---', '# front', '---', '# Title', '', '```sh', '# Fenced', '```', ''],
    ...['<!--', '## Hidden', '-->', '', ' ## Shifted'],
  ].join('\n');
  for (const anchor of ['front', 'fenced', 'hidden', 'shifted']) {
    const files = tree({ [page('a.md')]: body, 'README.md': page(`a.md#${anchor}`) });
    fails(files, 'README.md:1', new RegExp(`#${anchor}`));
  }
});

test('leaves out the pages, the specs and the mockup', () => {
  const dead = site('nowhere/');
  passes(tree({ [page('a.md')]: dead, 'docs/superpowers/a.md': dead, 'mockup/a.html': dead }));
});

test('fails when standard input lists no file', () => {
  fails(tree(), '(standard input):0', /no file to check/, []);
});

test('fails when none of the listed files is there', () => {
  fails(tree(), '(standard input):0', /no file to check/, ['gone.md']);
});

test('passes over a listed file that was deleted', () => {
  passes(tree(), ['README.md', 'gone.md']);
});

test('passes over a listed directory, as git lists a repository inside this one', () => {
  passes(tree(), ['README.md', 'server/']);
});

test('passes a nav that has every page and no other', () => {
  const files = { [page('run/watch.md')]: '# Watch\n' };
  // A comment is not an entry.
  const text = nav('index.md', 'configure/variables.md', 'run/watch.md') + '\n# "old.md"\n';
  const inside = text.replace('nav = [\n', 'nav = [\n  # "run/old.md",\n');
  assert.notEqual(inside, text);
  passes(tree({ ...files, [toml]: `# nav = ["gone.md"]\n${inside}` }));
});

test('fails on a nav entry that names no page', () => {
  const text = nav('index.md', 'configure/variables.md', 'run/watched.md');
  fails(tree({ [toml]: text }), `${toml}:4`, /run\/watched\.md/);
});

test('fails on a page that is not in the nav', () => {
  const text = nav('index.md', 'configure/variables.md');
  const files = tree({ [page('run/watch.md')]: '# Watch\n', [toml]: text });
  fails(files, 'wiki/run/watch.md:1', /not in the nav/);
});

test('fails on a part with no page', () => {
  const text = nav('index.md', 'configure/variables.md').replace(']\n#', '  { "Run" = [\n  ] },\n]\n#');
  fails(tree({ [toml]: text }), `${toml}:5`, /no page/);
});

test('fails when the Markdown extensions are the ones of another version of Zensical', () => {
  const image = 'DOCS_IMAGE := zensical/zensical:0.2.0@sha256:0a\n';
  fails(tree({ Makefile: image }), `${toml}:5`, /0\.1\.8.*0\.2\.0/);
  fails(tree({ Makefile: 'DOCS_IMAGE :=\n' }), 'Makefile:0', /DOCS_IMAGE/);
  const silent = nav('index.md', 'configure/variables.md').replace(/#.*/, '');
  fails(tree({ [toml]: silent }), `${toml}:0`, /Defaults of Zensical/);
});

for (const [name, text, reason] of [
  ['no zensical.toml', null, /not found/],
  ['a zensical.toml with no nav', '[project]\n# Defaults of Zensical 0.1.8.\n', /no nav/],
  ['an empty nav', 'nav = [\n]\n# Defaults of Zensical 0.1.8.\n', /no page/],
]) {
  test(`fails on ${name}`, () => {
    fails(tree({ [toml]: text }), `${toml}:0`, reason);
  });
}

test('passes a page that has every variable and no other', () => {
  passes(tree({ [variables]: '# All\n\nBBUI_MODE, BBUI_GRAFANA_URL and the `BBUI_*` others.\n' }));
});

test('fails on a variable the page does not have', () => {
  const source = '// The mode.\nconst mode = env.BBUI_MODE;\nenv.BBUI_LOKI_API;\n';
  fails(tree({ [settings]: source }), `${settings}:3`, /BBUI_LOKI_API/);
});

test('fails on a variable the code does not read', () => {
  const text = '# All\n\nBBUI_MODE BBUI_GRAFANA_URL\nBBUI_GONE\n';
  fails(tree({ [variables]: text }), `${variables}:4`, /BBUI_GONE/);
});

test('fails without the page of variables', () => {
  fails(tree({ [variables]: null }), `${variables}:0`, /not found/);
});

test('fails on a source that is gone, or that reads no variable', () => {
  const text = '# All\n\nBBUI_MODE\n';
  fails(tree({ [configJson]: null, [variables]: text }), `${configJson}:0`, /not found/);
  fails(tree({ [configJson]: '\n', [variables]: text }), `${configJson}:0`, /no BBUI_/);
});

test('fails when the version of package.json is not the first of the changelog', () => {
  const file = 'CHANGELOG.md';
  fails(tree({ [file]: '# Changelog\n\n## 1.1.0 (2026-12-12)\n' }), `${file}:3`, /1\.2\.0/);
  const late = '# Changelog\n\n## 1.1.0 (2026-12-12)\n\n## 1.2.0 (2026-12-29)\n';
  fails(tree({ [file]: late }), `${file}:3`, /1\.2\.0/);
  fails(tree({ [file]: '# Changelog\n\n## 1.2.0\n' }), `${file}:3`, /date/);
  fails(tree({ [file]: '# Changelog\n' }), `${file}:0`, /1\.2\.0/);
  fails(tree({ [file]: null }), `${file}:0`, /not found/);
});

test('passes json blocks, and jsonc ones with comment lines', () => {
  const body = [
    '# A',
    '```json title="config.json"',
    '{ "url": "https://example.org" }',
    '```',
    '!!! note',
    '',
    '    ``` { .jsonc }',
    '    // A comment.',
    '    [1]',
    '    ```',
    '````markdown',
    '```json',
    'not checked: it is the text of a markdown block',
    '```',
    '````',
  ];
  passes(tree({ [page('a.md')]: body.join('\n') }));
});

for (const [name, block] of [
  ['a trailing comma', ['```json', '{ "a": 1, }', '```']],
  ['a comment in json', ['```json', '// no', '{}', '```']],
  ['an indented block', ['    ~~~jsonc', '    {', '    ~~~']],
  ['a block that is not closed', ['```json', '{}']],
]) {
  test(`fails on ${name}`, () => {
    const files = tree({ [page('a/b.md')]: ['# B', '', ...block].join('\n') });
    fails(files, `${page('a/b.md')}:3`, /json|closed/i);
  });
}

/** Runs site.sh on a built site that has this page, and this style sheet if any, and nothing else. */
function checkSite(html, css) {
  const root = mkdtempSync(join(tmpdir(), 'site-'));
  roots.push(root);
  if (html !== null) writeFileSync(join(root, 'index.html'), html);
  if (css) writeFileSync(join(root, 'a.css'), css);
  const run = spawnSync(join(import.meta.dirname, 'site.sh'), [root], { encoding: 'utf8' });
  return { status: run.status, out: run.stdout + run.stderr };
}

const link = (href, icon = '') =>
  `<a href="${href}" class="md-nav__link">\n${icon}\n<span class="md-ellipsis">Name</span></a>\n`;

const built = [
  '<html><link rel="canonical" href="https://example.org/"><link rel="stylesheet" href="a.css">',
  '<nav class="md-path" aria-label="Breadcrumb"></nav>',
  // The menu's links have an icon, those of the page's own titles have none.
  link('./use/', '<svg></svg>') + link('#title'),
  '<p>A <img loading="lazy" src="a.png"> picture, a <a href="https://example.org/">link</a>.</p>',
].join('\n');

test('passes a built site as overrides/ makes it', () => {
  const { status, out } = checkSite(built);
  assert.equal(status, 0, out);
});

// The theme may write its pages another way: the check must say that it no longer finds what it reads.
for (const [name, from, to, reason] of [
  ['the links of the menu', 'href="./use/" class="md-nav__link"', 'class="menu" href="./use/"', /no link/],
  ['the path', 'class="md-path" aria-label="Breadcrumb"', 'aria-label="Navigation"', /screen reader/],
]) {
  test(`fails on a built site where ${name} cannot be found`, () => {
    assert.ok(built.includes(from));
    const { status, out } = checkSite(built.replace(from, to));
    assert.equal(status, 1, out);
    assert.match(out, reason);
  });
}

for (const [name, html, reason] of [
  ['with no page', null, /no page/],
  ["with the theme's repository link", '<html><a data-md-component="source">', /api\.github\.com/],
  [
    'with a picture that loads at once, beside one that waits',
    '<html><img loading="lazy" src="a.png"><img src="b.png">',
    /loading="lazy"/,
  ],
  ['with a tag that goes on the next line', '<html><img\nsrc="a.png">', /loading="lazy"/],
  [
    'with a page of the menu that has no icon',
    `<html>${link('./use/', '<svg></svg>')}${link('./run/')}`,
    /no icon.*\.\/run\/$/m,
  ],
  ['with a first page that has no icon', `<html>${link('')}`, /no icon.*: \.\/$/m],
  [
    "with the theme's name for the path of the page",
    '<html><nav class="md-path" aria-label="Navigation">',
    /screen reader/,
  ],
  ['with a script from elsewhere', '<html><script src="https://example.org/a.js">', /another site/],
  [
    'with a font from elsewhere',
    '<html><link href="//example.org/a.css" rel="stylesheet">',
    /another site/,
  ],
  ['with a style from elsewhere', '<html><style>@import "//example.org/a.css";</style>', /another site/],
  [
    'with a second size of a picture from elsewhere',
    "<html><img loading='lazy' srcset='a.png 1x, https://example.org/b.png 2x'>",
    /another site/,
  ],
  [
    'with a frame from elsewhere, its tag on two lines',
    '<html><iframe width="560"\n  src="https://example.org/a">',
    /another site/,
  ],
  ['with a diagram', '<html><pre class="mermaid">', /another site/],
]) {
  test(`fails on a built site ${name}`, () => {
    const { status, out } = checkSite(html);
    assert.equal(status, 1, out);
    assert.match(out, reason);
  });
}

test('fails on a built site with a style sheet that loads from elsewhere', () => {
  const { status, out } = checkSite('<html></html>', '@import "https://example.org/a.css";');
  assert.equal(status, 1, out);
  assert.match(out, /another site/);
});

const rules = page('develop/rules.md');
const cited = tree({
  Makefile: 'DOCS_IMAGE := zensical/zensical:0.1.8@sha256:0a\ncheck: ## All\ntest-docs:\n',
  'lab/tests/browser/now.spec.ts': '',
  'src/data/rules.test.ts': "describe('federated state', () => {});\n",
});

test('passes paths, make targets and names of tests that exist', () => {
  const lines = [
    '`server/settings.ts`, `server/settings.ts:12`, `server/http/`, `tests/browser/`',
    '`lab/.render/`, `lab/.render/rules.yml`, `other/place.ts`, `server/*.ts`, server/gone.ts',
    '`server/my-branch`, `server/some-action`',
    '`make check`, `make check test-docs`, `make test-docs PART=load`, make it',
    '`make -C lab gone`, `make -n check`, `make lab-*`, `make check 2>&1 | tee log`',
    '```bash',
    'make check   # everything, make gone too',
    '```',
    '```text',
    'make sure of it',
    '```',
  ];
  const named = '**Tests:** `src/data/rules.test.ts`, "federated state", and `server/settings.ts`.\n';
  passes({ ...cited, [page('index.md')]: lines.join('\n'), [rules]: named });
});

test('refuses a path that is not in the repository, in any Markdown file but the records', () => {
  const text = '# Notes\n\nIn `server/gone.ts`.\n';
  for (const file of ['NOTES.md', page('index.md')]) {
    fails({ ...cited, [file]: text }, `${file}:3`, /server\/gone\.ts is not in the repository/);
  }
  passes({ ...cited, 'docs/superpowers/plans/old.md': text });
  passes({ ...cited, 'CHANGELOG.md': `${cited['CHANGELOG.md']}\nThe file \`server/gone.ts\` left.\n` });
});

test('refuses a make target that does not exist, in a sentence and in a block', () => {
  const commands = ['make gone X=1', '$ make gone', 'LAB=0 make gone', 'make check && make gone'];
  const blocks = commands.map((command) => `# Notes\n\`\`\`bash\n${command}\n\`\`\`\n`);
  for (const text of ['# Notes\n\nRun `make check gone`.\n', ...blocks]) {
    fails({ ...cited, 'NOTES.md': text }, 'NOTES.md:3', /make gone is no target of Makefile/);
  }
});

test('refuses the name of a test that its file does not have', () => {
  const named = (line) => ({ ...cited, [rules]: `# Rules\n\n${line}\n` });
  const at = `${rules}:3`;
  const gone = '**Test:** `src/data/rules.test.ts`, "the old name".';
  fails(named(gone), at, /"the old name" is not in src\/data\/rules\.test\.ts/);
  fails(named('**Test:** "federated state".'), at, /is not in a file named before it/);
});

test('refuses a README of more than 120 lines', () => {
  passes(tree({ 'README.md': 'A line.\n'.repeat(120) }));
  fails(tree({ 'README.md': 'A line.\n'.repeat(121) }), 'README.md:121', /121 lines, 120 at most/);
});

test('refuses an example at another schema than the last, or of another version than the first', () => {
  const migrations = {
    'server/db/migrations/0001_users.sqlite.sql': '',
    'server/db/migrations/0002_store.sqlite.sql': '',
  };
  const status = page('run/watch.md');
  const example = (schema, version = '1.2.0', kept = 2) => ({
    ...tree(migrations),
    [page('install/start.md')]: `new SQLite database at schema ${schema}\n`,
    [page('run/backup.md')]: `ends with \`SQLite database at schema ${kept}\`\n`,
    [page('run/upgrade.md')]:
      'moved from schema 1 to 2, copy in bbui.db.schema-1.before-1.2.0\nthe old `PostgreSQL database at schema 1`\n',
    [status]: `{"version":"${version}","schema":2}\n`,
  });
  passes(example(2));
  fails(example(1), `${page('install/start.md')}:1`, /at schema 1: the last migration is 2/);
  fails(example(2, '1.2.0', 1), `${page('run/backup.md')}:1`, /SQLite database at schema 1: the last/);
  fails(example(2, '1.1.0'), `${status}:1`, /the example of wiki\/run\/upgrade\.md:1 is of 1\.2\.0/);
});
