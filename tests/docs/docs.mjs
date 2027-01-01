// What the strict build of the site (make docs) cannot see:
// - in the files of the repository outside the pages, each address of the site and each path of a
//   page names a page that is there, and its anchor a heading of that page; an address of a picture
//   names one that make docs-pictures takes, since git has none of them. The demo is beside the
//   pages, in demo/ (make docs-demo): a link to its first page passes, and no other;
// - wiki/configure/variables.md names every BBUI_* variable that the server reads, and no other;
// - the nav of zensical.toml has every page, and no other, and no part without a page;
// - the Markdown extensions of zensical.toml are the ones of the version that builds the site;
// - every json and jsonc block of the pages parses;
// - the answers and the log lines that the pages show have the last schema of the database, and one
//   version of BBUI, the same in all of them;
// - each file, folder/ and make target of the repository that a Markdown file has as code is there, but
//   in the records and the changelog, which may name one of their time;
// - each test that wiki/develop/rules.md names, "in quotes", is in the file named before it;
// - README.md stays a front page, of 120 lines at most;
// - CHANGELOG.md starts with the version of package.json.
// Run by make test-docs: node docs.mjs [root], the files of the repository on standard input, each
// ended by a NUL byte (git ls-files -z). Prints "FAIL: <file>:<line>: <reason>" and exits 1.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const root = process.argv[2] ?? process.cwd();
const PAGES = 'wiki';
const VARIABLES = 'wiki/configure/variables.md';
const CONFIG = 'zensical.toml';
const MAKEFILE = 'Makefile';
const VIEWS = 'tests/pictures/pictures.spec.ts';
const CHANGELOG = 'CHANGELOG.md';
const RULES = 'wiki/develop/rules.md';
const README = 'README.md';
const README_MAX = 120;
const MIGRATION = /^server\/db\/migrations\/(\d{4})_\w+\.sqlite\.sql$/;
const SOURCES = ['server/settings.ts', 'server/http/configJson.ts'];
// The specs and the mockup are records, which may name a page of their time.
const RECORDS = ['docs/superpowers/', 'mockup/'];
const LEFT_OUT = [`${PAGES}/`, ...RECORDS];
// What the make targets write, which git ignores.
const GENERATED = ['lab/.render', 'wiki/images/shots', 'wiki/images/readme'];

let failures = 0;
function fail(file, line, reason) {
  console.error(`FAIL: ${file}:${line}: ${reason}`);
  failures++;
}

/** A file under the root, or null when there is none. */
function read(file) {
  try {
    return readFileSync(join(root, file), 'utf8');
  } catch (error) {
    // git also lists a deleted file, and a repository inside this one as a directory.
    if (['ENOENT', 'ENOTDIR', 'EISDIR'].includes(error.code)) return null;
    throw error;
  }
}

/**
 * The lines of a page that are not in a fenced block or a comment, and its fenced blocks. A fence
 * may be indented or quoted, as in an admonition.
 */
function parsePage(text) {
  const prose = [];
  const blocks = [];
  let block = null;
  let comment = false;
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (block) {
      const end = /^(?:[ \t]*>)*[ \t]*(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (end && end[1].startsWith(block.fence)) {
        block.closed = true;
        block = null;
      } else {
        block.lines.push(line.startsWith(block.prefix) ? line.slice(block.prefix.length) : line);
      }
      prose.push('');
      continue;
    }
    let rest = line;
    if (comment) {
      const end = rest.indexOf('-->');
      comment = end < 0;
      rest = comment ? '' : rest.slice(end + 3);
    }
    const open = /^((?:[ \t]*>)*[ \t]*)(`{3,}|~{3,})([^`]*)$/.exec(rest);
    if (open) {
      const [, prefix, fence, info] = open;
      // "json", 'json title="x"' or "{ .json }".
      const language = /^\s*(?:\{[^}]*?\.)?([\w+-]*)/.exec(info)[1].toLowerCase();
      block = { fence, prefix, language, line: index + 1, lines: [], closed: false };
      blocks.push(block);
      prose.push('');
      continue;
    }
    // A comment written as code is text.
    rest = rest.replace(/(`+).*?\1|<!--.*?-->/g, (match) => (match.startsWith('`') ? match : ''));
    const start = rest.replace(/(`+).*?\1/g, (code) => ' '.repeat(code.length)).indexOf('<!--');
    if (start >= 0) {
      comment = true;
      rest = rest.slice(0, start);
    }
    prose.push(rest);
  }
  return { prose, blocks };
}

/** The text of a heading, its Markdown removed. What is written as code stays as it is. */
function headingText(source) {
  return source
    .split(/(`+[^`]*`+)/)
    .map((part, index) =>
      index % 2
        ? part.replace(/^`+|`+$/g, '')
        : part
            // An escaped _ is text, not emphasis.
            .replace(/\\_/g, '\0')
            .replace(/!\[[^\]]*\](?:\([^)]*\)|\[[^\]]*\])/g, '')
            .replace(/\[([^\]]*)\](?:\([^)]*\)|\[[^\]]*\])/g, '$1')
            .replace(/<[^>]*>|&#?\w+;/g, '')
            .replace(/(?<!\w)(_{1,2})(.+?)\1(?!\w)/g, '$2')
            .replace(/\0/g, '_')
    )
    .join('');
}

// The anchors, as Python-Markdown's toc makes them.
function slug(text) {
  return text
    .normalize('NFKD')
    .replace(/\P{ASCII}/gu, '')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[-\s]+/g, '-');
}

function anchorsOf(text) {
  // The front matter of a page holds no heading.
  const { prose } = parsePage(text.replace(/^---\r?\n[\s\S]*?\n---\r?\n/, ''));
  // A heading in a quote or an admonition is not read: a link to it fails, which shows.
  const headings = prose
    .map((line) => /^#{1,6}(?!#)(.*?)#*[ \t]*$/.exec(line)?.[1])
    .filter((heading) => heading !== undefined);
  const attributes = /[ \t]*\{:?([^{}]*)\}[ \t]*$/;
  const given = headings.map((heading) => /#([^\s}]+)/.exec(attributes.exec(heading)?.[1])?.[1]);
  const anchors = new Set(given.filter(Boolean));
  headings.forEach((heading, index) => {
    if (given[index]) return;
    let id = slug(headingText(heading.replace(attributes, '').trim()));
    // A repeated heading gets _1, then _2.
    while (!id || anchors.has(id)) {
      const numbered = /^(.*)_(\d+)$/.exec(id);
      id = numbered ? `${numbered[1]}_${Number(numbered[2]) + 1}` : `${id}_1`;
    }
    anchors.add(id);
  });
  return anchors;
}

// An address of the site, or a path of a page: by itself, relative, or in an address of a file of
// this repository. The path of another repository's wiki is not one.
const ADDRESS = /https:\/\/sckyzo\.github\.io\/bluebanquise-ui(?![\w-])([^\s"'`<>()[\]{}|\\]*)/g;
const REPOSITORY =
  '(?:github\\.com/SckyzO/bluebanquise-ui/(?:blob|tree|edit|raw)|raw\\.githubusercontent\\.com/SckyzO/bluebanquise-ui)/[\\w.-]+/';
const PATH = new RegExp(
  `(?:(?<![\\w./-])(?:\\.{1,2}/)*|${REPOSITORY})(${PAGES}/[\\w./-]*?\\.md)(?![\\w-])(#[\\w-]+)?`,
  'g'
);

/** The page an address of the site shows, or null. */
function pageAt(path) {
  const name = path.replace(/^\/+|\/+$/g, '').replace(/(^|\/)index\.html$/, '');
  const candidates = [name ? `${PAGES}/${name}/index.md` : `${PAGES}/index.md`];
  if (name && !/(^|\/)index$/.test(name)) candidates.push(`${PAGES}/${name}.md`);
  return candidates.find((file) => existsSync(join(root, file))) ?? null;
}

/** The paths of the pictures on the site: a view of VIEWS gives two, light and dark. */
function picturesTaken() {
  const views = (read(VIEWS) ?? '').matchAll(/^ {2}'([\w-]+\/[\w-]+)': \{$/gm);
  return new Set(
    [...views].flatMap(([, name]) => ['light', 'dark'].map((theme) => `images/${name}-${theme}.png`))
  );
}

function checkTarget(file, line, link, target, anchor) {
  if (target === null || read(target) === null) {
    fail(file, line, `${link} names no page of ${PAGES}/`);
  } else if (anchor && !anchorsOf(read(target)).has(anchor)) {
    fail(file, line, `${link}: no heading of ${target} has the anchor #${anchor}`);
  }
}

/** The files of the repository that are there, each with its text. */
function readListed() {
  const names = readFileSync(0, 'utf8').split('\0').filter(Boolean);
  const files = new Map(names.map((name) => [name, read(name)]).filter(([, text]) => text !== null));
  if (files.size === 0) fail('(standard input)', 0, 'no file to check: pipe git ls-files -z');
  return files;
}

function checkLinks(files) {
  const pictures = picturesTaken();
  for (const [file, text] of files) {
    if (LEFT_OUT.some((folder) => file.startsWith(folder))) continue;
    for (const [index, line] of text.split('\n').entries()) {
      for (const match of line.matchAll(ADDRESS)) {
        // The punctuation of a sentence is not part of the address.
        const link = match[0].replace(/[.,;:!?*_]+$/, '');
        const rest = link.slice(link.indexOf('/bluebanquise-ui') + '/bluebanquise-ui'.length);
        const [address, anchor] = rest.split('#');
        const path = address.split('?')[0].replace(/^\/+/, '');
        if (path === 'demo/' && !anchor) continue;
        if (!path.startsWith('images/')) {
          checkTarget(file, index + 1, link, pageAt(path), anchor);
        } else if (!pictures.has(path)) {
          fail(file, index + 1, `${link} is not a picture that ${VIEWS} takes`);
        }
      }
      for (const [, path, anchor] of line.matchAll(PATH)) {
        checkTarget(file, index + 1, path + (anchor ?? ''), path, anchor?.slice(1));
      }
    }
  }
}

/** The languages of a block of commands. */
const SHELL = ['', 'bash', 'sh', 'shell', 'console'];

/** The code of a page, each piece with its line: what is between backquotes, and the commands. */
function* codeOf(text) {
  const { prose, blocks } = parsePage(text);
  for (const [index, line] of prose.entries()) {
    for (const [, , code] of line.matchAll(/(`+)(.+?)\1/g)) yield [index + 1, code.trim()];
  }
  for (const { language, line, lines } of blocks) {
    if (!SHELL.includes(language)) continue;
    for (const [index, code] of lines.entries()) yield [line + index + 1, code.trim()];
  }
}

/** The targets of the `make` commands of a line of code. */
function* targetsOf(code) {
  for (const command of code.replace(/(^|\s)#.*/, '').split(/&&|[;|]/)) {
    const words = /^\s*(?:\$ )?(?:\w+=\S* )*make (.*)/.exec(command)?.[1].trim().split(/\s+/) ?? [];
    for (const word of words) {
      if (/^\w+=/.test(word)) continue;
      // An option, whose value would pass for a target, a redirection or a pattern: the rest is not read.
      if (!/^[a-z][a-z0-9-]*$/.test(word)) break;
      yield word;
    }
  }
}

function checkReferences(files) {
  const names = [...files.keys()];
  const paths = new Set();
  for (const name of names) {
    for (let path = name; path !== '.'; path = dirname(path)) paths.add(path);
  }
  const targets = new Set(
    [...(read(MAKEFILE) ?? '').matchAll(/^([a-z][a-z0-9-]*):(?!=)/gm)].map(([, name]) => name)
  );
  /** A list of files may name them from a folder it is about: `tests/browser/` of lab/. */
  const isThere = (path) =>
    paths.has(path) ||
    names.some((name) => `/${name}/`.includes(`/${path}/`)) ||
    GENERATED.some((folder) => `${path}/`.startsWith(`${folder}/`));
  for (const [file, text] of files) {
    if (!file.endsWith('.md') || file === CHANGELOG) continue;
    if (RECORDS.some((folder) => file.startsWith(folder))) continue;
    for (const [line, code] of codeOf(text)) {
      // A file has an extension and a folder ends with a slash: a branch or an action has neither.
      const path = /^([\w.-]+(?:\/[\w.@-]+)*(?:\/|\.\w+))(?::\d+)?$/.exec(code)?.[1];
      const isOurs = path?.includes('/') && paths.has(path.split('/')[0]);
      if (isOurs && !isThere(path.replace(/\/$/, ''))) {
        fail(file, line, `${path} is not in the repository`);
      }
      for (const target of targetsOf(code)) {
        if (!targets.has(target)) fail(file, line, `make ${target} is no target of ${MAKEFILE}`);
      }
    }
  }
}

function checkNamedTests() {
  for (const [index, line] of (read(RULES) ?? '').split('\n').entries()) {
    if (!/^\*\*Tests?:\*\*/.test(line)) continue;
    let file = null;
    for (const [, path, title] of line.matchAll(/`([^`]+)`|"([^"]+)"/g)) {
      if (path) file = path.includes('/') ? path : file;
      else if (!(file && read(file))?.includes(title.replace(/,$/, ''))) {
        fail(RULES, index + 1, `"${title}" is not in ${file ?? 'a file named before it'}`);
      }
    }
  }
}

function checkReadme() {
  const lines = (read(README) ?? '').trimEnd().split('\n').length;
  if (lines > README_MAX) {
    fail(README, lines, `${lines} lines, ${README_MAX} at most: the rest goes in ${PAGES}/`);
  }
}

/** The BBUI_* names of a text, each with the line it is first on. BBUI_* itself is none. */
function variablesOf(text) {
  const names = new Map();
  for (const [index, line] of text.split('\n').entries()) {
    for (const [name] of line.matchAll(/(?<!\w)BBUI_(?:[A-Z0-9]+_)*[A-Z0-9]+(?![\w*])/g)) {
      if (!names.has(name)) names.set(name, index + 1);
    }
  }
  return names;
}

function checkVariables() {
  const page = read(VARIABLES);
  if (page === null) fail(VARIABLES, 0, 'not found');
  const documented = variablesOf(page ?? '');
  const readNames = new Set();
  let whole = true;
  for (const source of SOURCES) {
    const text = read(source);
    const names = variablesOf(text ?? '');
    if (names.size === 0) {
      fail(source, 0, text === null ? 'not found' : 'no BBUI_* variable is read here');
      whole = false;
    }
    for (const [name, line] of names) {
      if (page !== null && !readNames.has(name) && !documented.has(name)) {
        fail(source, line, `${name} is not in ${VARIABLES}`);
      }
      readNames.add(name);
    }
  }
  // Without every source, what one of them reads would be taken for unknown.
  if (!whole) return;
  for (const [name, line] of documented) {
    if (!readNames.has(name)) fail(VARIABLES, line, `${name} is not read by the server`);
  }
}

/** The pages, by their paths under wiki/. */
function listPages() {
  if (!existsSync(join(root, PAGES))) return [];
  const names = readdirSync(join(root, PAGES), { recursive: true });
  return names.filter((name) => name.endsWith('.md')).sort();
}

// The strict build passes a page that the nav leaves out, and a nav entry that names no page.
// The host has no TOML parser: the entries are the quoted .md paths between the nav's brackets.
function checkNav(pages) {
  const text = read(CONFIG);
  if (text === null) return fail(CONFIG, 0, 'not found');
  const start = /^[ \t]*nav[ \t]*=[ \t]*\[/m.exec(text);
  if (!start) return fail(CONFIG, 0, 'no nav = [ … ] block found');
  const entries = new Map();
  // Strings and comments are read whole, so that their brackets do not count.
  const tokens = /"([^"\n]*)"|'([^'\n]*)'|#.*|[[\]\n]/g;
  tokens.lastIndex = start.index;
  let line = text.slice(0, start.index).split('\n').length;
  let depth = 0;
  let closed = false;
  let opened = false;
  for (let match; !closed && (match = tokens.exec(text)); ) {
    const [token, double, single] = match;
    const value = double ?? single;
    if (token === '\n') line++;
    else if (token === '[') {
      depth++;
      opened = true;
    } else if (token === ']') {
      closed = --depth === 0;
      if (opened && !closed) fail(CONFIG, line, 'this part of the nav has no page');
      opened = false;
    } else if (value !== undefined) {
      opened = false;
      if (value.endsWith('.md')) entries.set(value, line);
    }
  }
  if (!closed) return fail(CONFIG, 0, 'no nav = [ … ] block found: it is not closed');
  if (entries.size === 0) return fail(CONFIG, 0, 'the nav names no page');
  for (const [name, at] of entries) {
    if (!pages.includes(name)) fail(CONFIG, at, `the nav has ${name}, which is not in ${PAGES}/`);
  }
  for (const name of pages) {
    if (!entries.has(name)) fail(`${PAGES}/${name}`, 1, `this page is not in the nav of ${CONFIG}`);
  }
}

// The table of extensions replaces the defaults of Zensical: with a new version, a default that is new
// or changed would be missing without a word.
function checkExtensions() {
  const image = /^DOCS_IMAGE\s*:?=\s*zensical\/zensical:([\w.-]+)/m.exec(read(MAKEFILE) ?? '')?.[1];
  if (!image) return fail(MAKEFILE, 0, 'no DOCS_IMAGE of zensical/zensical found');
  const lines = (read(CONFIG) ?? '').split('\n');
  const at = lines.findIndex((line) => /^# Defaults of Zensical [\w.-]+\.$/.test(line));
  if (at < 0) return fail(CONFIG, 0, 'no line "# Defaults of Zensical <version>."');
  const version = lines[at].slice('# Defaults of Zensical '.length, -1);
  if (version === image) return;
  fail(
    CONFIG,
    at + 1,
    `the Markdown extensions are the ones of ${version}, and ${MAKEFILE} builds with ${image}`
  );
}

function checkExamples(pages) {
  if (pages.length === 0) fail(PAGES, 0, 'no page found');
  for (const name of pages) {
    const file = `${PAGES}/${name}`;
    for (const block of parsePage(read(file)).blocks) {
      if (!block.closed) {
        fail(file, block.line, 'this fenced block is not closed');
        continue;
      }
      if (block.language !== 'json' && block.language !== 'jsonc') continue;
      let lines = block.lines;
      if (block.language === 'jsonc') lines = lines.filter((line) => !/^\s*\/\//.test(line));
      try {
        JSON.parse(lines.join('\n'));
      } catch (error) {
        const reason = error.message.replace(/\s+/g, ' ');
        fail(file, block.line, `this ${block.language} block does not parse: ${reason}`);
      }
    }
  }
}

/** What BBUI says of its schema and of its version, as its log and its API write it. */
const SCHEMAS = [
  /"schema":(\d+)/g,
  /\b(?:new \w+|SQLite) database at schema (\d+)/g,
  /\bfrom schema \d+ to (\d+)/g,
  /\bdatabase is at schema (\d+)/g,
];
const VERSIONS = [/"version":"(\d+\.\d+\.\d+)"/g, /\.before-(\d+\.\d+\.\d+)/g];

function checkVersions(pages, files) {
  const schema = Math.max(0, ...[...files.keys()].map((name) => Number(MIGRATION.exec(name)?.[1] ?? 0)));
  let first = null;
  for (const name of pages) {
    const file = `${PAGES}/${name}`;
    for (const [index, line] of read(file).split('\n').entries()) {
      for (const [said, number] of SCHEMAS.flatMap((form) => [...line.matchAll(form)])) {
        if (Number(number) !== schema) {
          fail(file, index + 1, `${said}: the last migration is ${schema}`);
        }
      }
      for (const [said, version] of VERSIONS.flatMap((form) => [...line.matchAll(form)])) {
        first ??= { version, at: `${file}:${index + 1}` };
        if (version !== first.version) {
          fail(file, index + 1, `${said}: the example of ${first.at} is of ${first.version}`);
        }
      }
    }
  }
}

function checkChangelog() {
  const text = read(CHANGELOG);
  if (text === null) return fail(CHANGELOG, 0, 'not found');
  const { version } = JSON.parse(read('package.json'));
  const lines = text.split('\n');
  const first = lines.findIndex((line) => line.startsWith('## '));
  const [, name, date] = /^## (\S+)(?: \((\d{4}-\d\d-\d\d)\))?$/.exec(lines[first]) ?? [];
  if (name !== version) {
    fail(CHANGELOG, first + 1, `the first part is not ${version}, the version of package.json`);
  } else if (date === undefined) {
    fail(CHANGELOG, first + 1, `${version} has no date, as in "## ${version} (2026-12-29)"`);
  }
}

const files = readListed();
checkLinks(files);
checkReferences(files);
checkNamedTests();
checkReadme();
checkVariables();
checkChangelog();
const pages = listPages();
checkNav(pages);
if (read(CONFIG) !== null) checkExtensions();
checkExamples(pages);
checkVersions(pages, files);
if (failures > 0) process.exit(1);
console.log(
  'ok: the links to the pages, the table of variables, the changelog, the nav, the extensions, the examples and their versions, the paths, the make targets and the tests named hold'
);
