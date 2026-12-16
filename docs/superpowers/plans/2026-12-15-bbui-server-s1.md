# BBUI server, S1: serve the UI from a Node server. Implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** nginx leaves the runtime image. A small Node server serves the same demo with the same headers and cache rules, renders `config.json` exactly as nginx's start script did, and can serve the UI under a base path.

**Architecture:** A dependency-free `node:http` server in `server/`, bundled by a second Vite build (`vite.server.config.ts`, SSR mode) into `dist-server/bbui.js`. At start it reads `BBUI_LISTEN` and `BBUI_BASE_PATH`, renders `config.json` once, loads `dist/` into memory with gzip copies and ETags, and rewrites `index.html` for the base path. Then it answers every request from memory. The page carries its base path in a `<meta>` tag, which the app reads for its router and for `config.json`. The runtime image is the build stage's `node:26-bookworm-slim`, without npm. Demo mode only.

**Tech Stack:** Node 26 (`node:http`, `node:zlib`, `node:crypto`), TypeScript, Vite 8 (relative `base`, SSR build), Vitest 5 projects, Playwright 1.64, React Router 7 (`basename`).

**Spec:** `docs/superpowers/specs/2026-12-15-bbui-store-design.md`, section 2 ("The server and the image"), "Tests" (the image), "Files", and "Delivery" (row S1).

## Global Constraints

- Everything runs in containers: `make …` and `./devctl run …`, never pnpm on the host. `make check` passes before every commit. End-to-end runs take the shared e2e lock when other worktrees run them too.
- No new dependency. The HTTP layer is Node's own `http` (spec, "Left to the builder"). The supply-chain settings are not touched.
- The image "runs as an unprivileged user with a read-only root filesystem, `/tmp` writable". The runtime base is `node:26-bookworm-slim@sha256:bc0a2afd3b74ce12222fc8bab99271e66257f021078f5f4a5d687a77d280c1d9`, the build stage's.
- "The demo's `docker run` does not change": `docker run --read-only --tmpfs /tmp -p 8080:8080 ghcr.io/sckyzo/bluebanquise-ui`, the same port and the same `BBUI_*` defaults.
- Every answer carries these four headers, byte for byte:
  - `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: no-referrer`
  - `X-Frame-Options: DENY`
- No code without a user. S1 has no `/api/`, no `/readyz`, no `BBUI_MODE`, no `hash-password` and no `backup`: they land in S3 with what uses them. `config.json` gains no key, because the UI warns on unknown keys.
- Tests never publish a host port. Port 8080 on the host is the maintainer's demo.
- Conventional commits in English, in the maintainer's voice, with no trailer. The message is written to a file and committed with `git commit -F`, never amended.
- One pull request: `feat(server): serve the UI from a Node server`.

## Review Focus

1. **A deep link opened cold under a base path** (`/webui/bbui/hosts/c017`, pasted into a new tab): the page, its scripts, its styles and `config.json` all load, and the links stay under the base. Tests: Task 6 (handler) and Task 8 (`base-path.spec.ts`).
2. **A browser holding an old `index.html` after a release** asks for a hashed asset that no longer exists: it gets a 404, never the app page served as JavaScript, and that 404 is not cached for a year. nginx did cache it, through `add_header … always`. Tests: Task 1 and Task 8.
3. **`docker stop`**: Node as PID 1 ignores SIGTERM unless told otherwise, and Docker then waits 10 s before killing it. The container must exit within 5 s. Tests: Task 7 (`stop`) and Task 8 (timed `docker stop`).
4. **A misconfiguration** gives one `bbui:` line and exit code 1, never a stack trace. Cases: a bad `BBUI_LISTEN` or `BBUI_BASE_PATH`, a port already taken, a template mounted as a directory (what `docker run -v` creates when the host file is missing), a `dist/` not built for this server. Tests: Tasks 2 and 7.
5. **Crafted request targets** (`//evil.example/webui/bbui`, the absolute form `GET http://evil.example/`, broken percent-encoding) cause no open redirect and no crash. Tests: Task 6.

---

### Task 1: Pin today's serving rules against the nginx image

**Files:**
- Create: `tests/e2e/serving.spec.ts`
- Modify: `docker/e2e-image.sh` (the Playwright `docker run` gains `-e E2E_IMAGE=1`)

**Interfaces:**
- Produces: `serving.spec.ts`, skipped unless `E2E_IMAGE` is set. Task 8 adds one test to it.

- [ ] **Step 1: Write the tests.** Every test starts with `test.skip(process.env.E2E_IMAGE === undefined, 'E2E_IMAGE is only set by make test-e2e-image')` and uses Playwright's `request` fixture. `SECURITY` is the four headers of the Global Constraints, with lower-case names.

```ts
test('the app page is revalidated and carries the security headers', async ({ request }) => {
  const res = await request.get('/');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toMatch(/^text\/html/);
  expect(res.headers()['cache-control']).toBe('no-cache');
  expect(res.headers()).toMatchObject(SECURITY);
});

test('a client-side route falls back to the app page', async ({ request }) => {
  const res = await request.get('/hosts/c017');
  expect(res.status()).toBe(200);
  expect(res.headers()['cache-control']).toBe('no-cache');
  expect(await res.text()).toContain('<div id="root">');
});

test('hashed assets are immutable for a year', async ({ request }) => {
  const page = await (await request.get('/')).text();
  const script = page.match(/assets\/index-[\w-]+\.js/)?.[0];
  const res = await request.get(`/${script}`);
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toMatch(/javascript/);
  expect(res.headers()['cache-control']).toBe('public, max-age=31536000, immutable');
  expect(res.headers()).toMatchObject(SECURITY);
});

test('config.json is never cached', async ({ request }) => {
  const res = await request.get('/config.json');
  expect(res.headers()['content-type']).toMatch(/^application\/json/);
  expect(res.headers()['cache-control']).toBe('no-store');
  expect(res.headers()).toMatchObject(SECURITY);
});

test('a missing asset is a 404, never the app page', async ({ request }) => {
  const res = await request.get('/assets/index-gone.js');
  expect(res.status()).toBe(404);
  expect(await res.text()).not.toContain('<div id="root">');
  expect(res.headers()).toMatchObject(SECURITY);
});

test('scripts are gzipped for a browser that accepts it', async ({ request }) => {
  const page = await (await request.get('/')).text();
  const script = page.match(/assets\/index-[\w-]+\.js/)?.[0];
  const res = await request.get(`/${script}`, { headers: { 'accept-encoding': 'gzip' } });
  expect(res.headers()['content-encoding']).toBe('gzip');
});
```

- [ ] **Step 2: Run against today's image.** `make test-e2e-image`. Expected: PASS, the six new tests included. The rules are today's.
- [ ] **Step 3: Commit.** `test(e2e): pin how the image serves the app`

### Task 2: Server settings, and the server's place in the toolchain

**Files:**
- Create: `server/settings.ts`, `server/settings.test.ts`, `server/tsconfig.json`
- Modify: `vite.config.ts` (`test.projects`), `package.json` (`typecheck`)

**Interfaces:**
- Produces:
  - `type Settings = { host: string; port: number; basePath: string }`;
  - `class SettingsError extends Error`;
  - `readSettings(env: NodeJS.ProcessEnv): Settings`, which throws `SettingsError` with a one-line message.

- [ ] **Step 1: Toolchain.**
  - `vite.config.ts`: `test` becomes `{ projects: [{ test: { name: 'app', include: ['src/**/*.test.{ts,tsx}'], environment: 'jsdom', setupFiles: './src/test-setup.ts' } }, { test: { name: 'server', include: ['server/**/*.test.ts'], environment: 'node' } }] }`. Inline projects inherit the root config.
  - `server/tsconfig.json` extends `../tsconfig.json` with `lib: ["ES2024"]` (no DOM), `types: ["node"]` and `include: ["."]`.
  - `package.json`: `"typecheck": "tsc --noEmit && tsc --noEmit -p server"`.
- [ ] **Step 2: Write the failing tests** in `server/settings.test.ts`:

```ts
it('defaults to 0.0.0.0:8080 under /', () =>
  expect(readSettings({})).toEqual({ host: '0.0.0.0', port: 8080, basePath: '/' }));
it('reads BBUI_LISTEN', () =>
  expect(readSettings({ BBUI_LISTEN: '127.0.0.1:8099' })).toMatchObject({ host: '127.0.0.1', port: 8099 }));
it('reads a bracketed IPv6 address', () =>
  expect(readSettings({ BBUI_LISTEN: '[::1]:8099' })).toMatchObject({ host: '::1', port: 8099 }));
it.each(['8080', ':8080', 'h:', 'h:0', 'h:65536', 'h:80x'])('refuses BBUI_LISTEN=%s', (v) =>
  expect(() => readSettings({ BBUI_LISTEN: v })).toThrow(
    new SettingsError(`BBUI_LISTEN must be <host>:<port>, got "${v}"`)));
it('adds the trailing slash of a base path', () =>
  expect(readSettings({ BBUI_BASE_PATH: '/webui/bbui' }).basePath).toBe('/webui/bbui/'));
it.each(['webui/bbui/', '/webui//bbui/', '/webui/../x/', '/./', '/a b/', '/webui/bbui/?x'])(
  'refuses BBUI_BASE_PATH=%s', (v) =>
    expect(() => readSettings({ BBUI_BASE_PATH: v })).toThrow(
      new SettingsError(`BBUI_BASE_PATH must be a path such as /webui/bbui/, got "${v}"`)));
```

- [ ] **Step 3: Run.** `./devctl run pnpm vitest run server/settings.test.ts`. Expected: FAIL, `readSettings` is not defined.
- [ ] **Step 4: Implement `readSettings`.** A base path is `/` followed by segments of `[A-Za-z0-9._~-]+`, each ending with `/`, with no `.` and no `..` segment. A missing trailing slash is added before the check.
- [ ] **Step 5: Run** the test file, then `make check`. Expected: PASS, and Vitest lists both projects, `app` and `server`.
- [ ] **Step 6: Commit.** `feat(server): read where the server listens and its base path`

### Task 3: config.json from the templates, as nginx rendered it

**Files:**
- Create: `server/http/configJson.ts`, `server/http/configJson.test.ts`

**Interfaces:**
- Produces:
  - `TEMPLATE_PATH = '/etc/bluebanquise-ui/config.json.template'`;
  - `LEGACY_TEMPLATE_PATH = '/etc/nginx/templates/config.json.template'`;
  - `renderTemplate(template: string, env: NodeJS.ProcessEnv): string`;
  - `chooseTemplate(paths: { mounted: string; legacy: string; builtIn: string }, exists: (path: string) => boolean): { path: string; legacy: boolean }`.

- [ ] **Step 1: Write the failing tests.** The expected values come from nginx's own `envsubst`, run once on `nginxinc/nginx-unprivileged:1.30.6-alpine` with the start script's variable list (every defined variable whose name matches `^BBUI_`).

```ts
const env = { BBUI_A: 'va', BBUI_Ax: 'long', BBUI_EMPTY: '', BBUI_Q: 'a"b$c\\d', BBUI_R: '${BBUI_A}', HOME: '/home/node' };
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
  expect(renderTemplate(template, env)).toBe(expected));
```

The template the image ships, rendered with the Dockerfile's defaults, parses as `{ clusterName: 'atlas', links: { grafana: 'http://mg1:3000/d/bb-node/node', explore: 'http://mg1:3000/explore', alertmanager: 'http://mg1:9093', prometheus: 'http://mg1:9090', thanos: 'http://mg1:10902' }, slurm: { partitionsLayout: 'auto', partitionsCardsMax: '4' }, nodeMapStyle: { preset: 'bluebanquise' } }`. The test reads `docker/config.json.template` from the repository.

`chooseTemplate`, with `{ mounted: 'M', legacy: 'L', builtIn: 'B' }`:
- nothing mounted gives `{ path: 'B', legacy: false }`;
- only `L` gives `{ path: 'L', legacy: true }`;
- both give `{ path: 'M', legacy: false }`.

- [ ] **Step 2: Run.** `./devctl run pnpm vitest run server/http/configJson.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** One pass over `/\$(?:\{([A-Za-z_][A-Za-z0-9_]*)\}|([A-Za-z_][A-Za-z0-9_]*))/g`. A match whose name starts with `BBUI_` and is defined in `env` (even empty) becomes the value. Any other match is kept as written.
- [ ] **Step 4: Run** the file, then `make check`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(server): render config.json as the nginx image did`

### Task 4: The app reads its base path from the page

**Files:**
- Modify:
  - `index.html`: `<meta name="bbui-base-path" content="/" />` after the viewport `<meta>`;
  - `src/main.tsx`;
  - `src/config.ts`;
  - `src/config.test.ts`.
- Create: `src/app/basePath.ts`, `src/app/basePath.test.ts`

**Interfaces:**
- Produces:
  - `readBasePath(doc: Document): string`. It returns the meta's `content` when it matches `/^\/([A-Za-z0-9._~-]+\/)*$/`, else `'/'`.
  - `routerBasename(basePath: string): string`. It returns `'/'` for `'/'`, else the path without its trailing slash.
  - `loadConfig(basePath = '/')`, which fetches `` `${basePath}config.json` ``.
- Consumes: the meta that Task 6 rewrites on the server.

- [ ] **Step 1: Write the failing tests.**
  - `readBasePath`:
    - no meta gives `'/'`;
    - `content="/webui/bbui/"` gives `'/webui/bbui/'`;
    - `content="javascript:alert(1)"` gives `'/'`;
    - `content="/webui/bbui"` gives `'/'`.
  - `routerBasename`:
    - `'/'` gives `'/'`;
    - `'/webui/bbui/'` gives `'/webui/bbui'`.
  - In `config.test.ts`, `loadConfig('/webui/bbui/')` calls `fetch` with `'/webui/bbui/config.json'`.
- [ ] **Step 2: Run.** `./devctl run pnpm vitest run src/app/basePath.test.ts src/config.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** In `main.tsx`, `readBasePath(document)` feeds both `loadConfig` and `createBrowserRouter(routes, { basename: routerBasename(basePath) })`. Links already go through React Router (`AppLink`), so they follow the basename.
- [ ] **Step 4: Run** `make check` and `make test-e2e`. Expected: PASS, unchanged under nginx, because the meta says `/`.
- [ ] **Step 5: Commit.** `feat(app): read the base path from the page`

### Task 5: Request metrics

**Files:**
- Create: `server/http/metrics.ts`, `server/http/metrics.test.ts`

**Interfaces:**
- Produces:
  - `type Route = 'page' | 'asset' | 'config' | 'healthz' | 'metrics' | 'other'`;
  - `type Metrics = { count(route: Route, code: number): void; render(): string }`;
  - `createMetrics(): Metrics`.

- [ ] **Step 1: Write the failing tests.** With nothing counted, `render()` is exactly:

```
# HELP bbui_http_requests_total HTTP requests answered, by route and status code.
# TYPE bbui_http_requests_total counter
```

Then count `('page', 200)` twice, `('asset', 304)` once and `('other', 404)` once. The output gains these lines, sorted by route then by code, and ends with a newline:

```
bbui_http_requests_total{route="asset",code="304"} 1
bbui_http_requests_total{route="other",code="404"} 1
bbui_http_requests_total{route="page",code="200"} 2
```

- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the file, then `make check`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(server): count the requests answered`

### Task 6: The site in memory and the request handler

**Files:**
- Create:
  - `server/http/site.ts`, `server/http/site.test.ts`;
  - `server/http/handler.ts`, `server/http/handler.test.ts`;
  - `server/testing/http.ts`: a raw request helper over `node:http` that does not decompress, for tests only.

**Interfaces:**
- Consumes: `Metrics` and `Route` (Task 5).
- Produces:
  - `type Asset = { body: Buffer; gzip: Buffer | null; type: string; etag: string }`;
  - `makeAsset(body: Buffer, type: string): Asset`;
  - `contentType(file: string): string`;
  - `type Site = { files: Map<string, Asset>; index: Asset }`. Its keys are paths relative to the base path, with a leading `/`, such as `/assets/index-abc.js`;
  - `class SiteError extends Error`;
  - `loadSite(distDir: string, basePath: string): Site`;
  - `SECURITY_HEADERS: Readonly<Record<string, string>>`;
  - `createHandler(deps: { site: Site; config: Asset; basePath: string; metrics: Metrics }): RequestListener`.

**The site:**
- **Types:**
  - `.html` is `text/html; charset=utf-8`;
  - `.js` is `text/javascript; charset=utf-8`;
  - `.css` is `text/css; charset=utf-8`;
  - `.json` is `application/json`;
  - `.svg` is `image/svg+xml`;
  - `.woff` is `font/woff` and `.woff2` is `font/woff2`;
  - `.png` is `image/png` and `.ico` is `image/x-icon`;
  - anything else is `application/octet-stream`.
- **gzip copy:** made at load for `text/*`, `application/json` and `image/svg+xml`. Other types get `gzip: null`.
- **ETag:** `W/"<the first 27 characters of the base64url SHA-256 of the body>"`.
- **`index.html` is rewritten once:**
  - the meta's `content` becomes the base path;
  - every `src="./assets/` and `href="./assets/` becomes `src="<base>assets/` and `href="<base>assets/`.
- **`loadSite` refuses a build it cannot serve** by throwing a `SiteError`:
  - with no meta: `dist/index.html has no <meta name="bbui-base-path">: was it built from this repository?`;
  - with no `./assets/` reference: `dist/index.html has no ./assets/ reference: build it with base "./"`.

**The handler checks these rules, in this order.** The route given to `metrics.count` is in brackets.

1. A method other than `GET` and `HEAD` gets 405, with `Allow: GET, HEAD` [other].
2. A target that does not start with `/` gets 400 [other]. The path is the target up to its first `?` or `#`, and is never decoded.
3. `/healthz` gets 200 with `ok\n` as `text/plain; charset=utf-8` [healthz].
4. `/metrics` gets 200 with `metrics.render()` as `text/plain; version=0.0.4; charset=utf-8` [metrics]. The request is counted after rendering.
5. When the base is not `/`, the base without its slash gets 301 [other]. Its `Location` is the configured base followed by the request's query, never built from the path.
6. A path outside the base gets 404 [other].
7. `<base>config.json` gets the config asset with `Cache-Control: no-store` [config].
8. `<base>assets/…`:
   - a known file gets `Cache-Control: public, max-age=31536000, immutable` [asset];
   - an unknown one gets 404 [other].
9. Any other known file gets `Cache-Control: no-cache` [page].
10. Everything else gets the rewritten `index.html` with `Cache-Control: no-cache` [page].

**On every answer:**
- the four `SECURITY_HEADERS`;
- `Cache-Control: no-store` on 301, 400, 404 and 405 and on `/healthz` and `/metrics`, with the bodies `Not found\n`, `Bad request\n` and `Method not allowed\n`;
- `Content-Type` and `Content-Length` on static answers.

**gzip:**
- It is sent when `Accept-Encoding` lists `gzip` and the asset has a gzip copy.
- `Vary: Accept-Encoding` is set on every answer for an asset that has a gzip copy.

**ETag and HEAD:**
- An answer with an `ETag` (static files and the page, not `config.json`) gives 304 with no body when `If-None-Match` lists its ETag.
- `HEAD` gives the same status and headers as `GET`, with no body.

- [ ] **Step 1: Write the failing site tests.**
  - **Fixture**, in a `mkdtempSync` directory:
    - `index.html`: `<!doctype html><html><head><meta name="bbui-base-path" content="/" /><script type="module" crossorigin src="./assets/index-abc.js"></script><link rel="stylesheet" crossorigin href="./assets/index-abc.css"></head><body><div id="root"></div></body></html>`;
    - `assets/index-abc.js`;
    - `assets/index-abc.css`;
    - `assets/font.woff2`.
  - **Assertions:**
    - under `/webui/bbui/`, the page contains `content="/webui/bbui/"`, `src="/webui/bbui/assets/index-abc.js"` and `href="/webui/bbui/assets/index-abc.css"`;
    - under `/`, the page contains `src="/assets/index-abc.js"`;
    - `/assets/index-abc.js` has the type `text/javascript; charset=utf-8` and a gzip copy;
    - `/assets/font.woff2` has the type `font/woff2` and `gzip: null`;
    - without the meta, `loadSite` throws `/bbui-base-path/`;
    - without `./assets/`, it throws `/base "\.\/"/`.
- [ ] **Step 2: Write the failing handler tests.** Each runs a real server on `127.0.0.1:0`, built from the fixture and a config asset holding `{"clusterName":"zephyr"}`.
  - **Under `/`:**
    - `GET /`: 200, `no-cache`, the four security headers and an ETag;
    - `GET /hosts/c017`: the page;
    - `GET /hosts/%E0%A4%A`: the page, with no crash;
    - `GET /assets/index-abc.js`: `immutable`;
    - `GET /assets/gone.js`: 404, `no-store`, the body `Not found\n`;
    - `GET /config.json`: `{"clusterName":"zephyr"}`, `application/json`, `no-store`.
  - **Encoding, conditional requests, methods:**
    - with `Accept-Encoding: gzip`, the answer has `Content-Encoding: gzip` and `Vary: Accept-Encoding`, and gunzips to the plain body;
    - without it, the plain body comes back;
    - `If-None-Match` with the ETag gives 304 with an empty body;
    - `HEAD /` gives the headers and the `Content-Length` of `GET`, with an empty body;
    - `POST /` gives 405 with `Allow: GET, HEAD`.
  - **Health and metrics:**
    - `GET /healthz` gives `ok\n`;
    - after `GET /`, `GET /metrics` holds `bbui_http_requests_total{route="page",code="200"} 1`.
  - **Every answer,** for `/`, `/assets/gone.js`, `/healthz`, `/metrics` and `POST /`, carries the four security headers.
  - **The absolute form** `GET http://evil.example/ HTTP/1.1`, sent on a raw `net` socket, gets 400.
  - **Under `/webui/bbui/`:**
    - `GET /webui/bbui/hosts/c017`: the page, holding `src="/webui/bbui/assets/index-abc.js"`;
    - `GET /webui/bbui/assets/index-abc.js`: the asset;
    - `GET /webui/bbui/config.json`: the config;
    - `GET /webui/bbui?director=1`: 301 to `/webui/bbui/?director=1`;
    - `GET /hosts/c017`: 404;
    - `GET //evil.example/webui/bbui`: 404 with no `Location`;
    - `/healthz` and `/metrics` still answer.
- [ ] **Step 3: Run.** `./devctl run pnpm vitest run server/http`. Expected: FAIL.
- [ ] **Step 4: Implement `loadSite`, then `createHandler`.**
- [ ] **Step 5: Run** `server/http`, then `make check`. Expected: PASS.
- [ ] **Step 6: Commit.** `feat(server): serve the built app from memory with today's rules`

### Task 7: The `bbui` command: serve and healthcheck

**Files:**
- Create:
  - `server/main.ts`, `server/main.test.ts`;
  - `server/serve.ts`, `server/serve.test.ts`;
  - `server/healthcheck.ts`;
  - `server/bbui.ts`, the entry;
  - `vite.server.config.ts`.
- Modify:
  - `package.json`: `"build": "vite build && vite build --config vite.server.config.ts"`;
  - `tsconfig.json`: `include` gains `vite.server.config.ts`;
  - `eslint.config.js` (ignores), `.gitignore` and `.dockerignore`: each gains `dist-server`.

**Interfaces:**
- Consumes: `readSettings` and `SettingsError` (Task 2), `renderTemplate`, `chooseTemplate` and the template paths (Task 3), `loadSite`, `makeAsset`, `SiteError` and `createHandler` (Task 6), `createMetrics` (Task 5).
- Produces:
  - `startServer(settings: Settings, handler: RequestListener): Promise<{ port: number; stop(): Promise<void> }>`, which rejects with a `ServeError`;
  - `healthcheck(settings: Settings): Promise<boolean>`;
  - `type Paths = { dist: string; builtInTemplate: string; mountedTemplate: string; legacyTemplate: string }`;
  - `type Io = { out(line: string): void; err(line: string): void; waitForStop(): Promise<void> }`;
  - `main(argv: string[], env: NodeJS.ProcessEnv, io: Io, paths: Paths): Promise<number>`;
  - the bundle `dist-server/bbui.js`.

**Rules:**
- **`vite.server.config.ts`:** `build: { ssr: 'server/bbui.ts', outDir: 'dist-server', emptyOutDir: true }` and `ssr: { noExternal: true }`.
- **`server/bbui.ts`** is the entry:
  - It derives `appDir` from `new URL('..', import.meta.url)`.
  - Its paths are `dist: <appDir>/dist`, `builtInTemplate: <appDir>/docker/config.json.template`, and Task 3's two mount paths.
  - `waitForStop` resolves on the first `SIGTERM` or `SIGINT`.
  - It sets `process.exitCode = await main(process.argv.slice(2), process.env, io, paths)`.
- **`main`:**
  - The command is `argv[0] ?? 'serve'`.
  - `serve` runs: settings, template choice, template read, `config.json` render, site load, start, waiting for stop, stop. It returns 0.
    - On the legacy path it prints, on stderr: `bbui: reading /etc/nginx/templates/config.json.template, the template path of the nginx image; mount the template at /etc/bluebanquise-ui/config.json.template, as the old path stops being read two releases from now`.
    - Once listening, it prints, on stdout: `bbui: serving the demo on <host>:<port> under <basePath>`.
  - `healthcheck` returns 0 when the check passes, else 1.
  - **Failures:** each prints one line on stderr and returns.
    - A `SettingsError`, `SiteError` or `ServeError` prints `bbui: <message>` and returns 1.
    - A template that cannot be read prints `bbui: cannot read <path>: <error code>` and returns 1.
    - An unknown command prints `bbui: unknown command "<x>": the commands are serve and healthcheck` and returns 2.
- **`startServer` errors:**
  - `EADDRINUSE`: `port <port> is already taken on <host> (BBUI_LISTEN)`;
  - `EADDRNOTAVAIL`: `<host> is not an address of this machine (BBUI_LISTEN)`;
  - anything else: `cannot listen on <host>:<port>: <code>`.
- **`stop()`:**
  - It calls `close()` and `closeIdleConnections()`, then resolves on `close`.
  - An unref'd 5 s timer calls `closeAllConnections()`.
- **`healthcheck`:**
  - It sends `GET http://<host>:<port>/healthz` with `AbortSignal.timeout(2000)`, and is true only for a 200.
  - `0.0.0.0` and `::` are probed as `127.0.0.1`. An IPv6 literal is bracketed.

- [ ] **Step 1: Write the failing tests.** Each `main` test uses a temporary `appDir`, holding the Task 6 fixture as `dist/` and a template, and paths in that directory.
  - **`main.test.ts`:**
    - `['nope']` returns 2, with one stderr line;
    - `BBUI_LISTEN=8080` returns 1, and stderr is exactly `['bbui: BBUI_LISTEN must be <host>:<port>, got "8080"']`;
    - a port held by a `net` server returns 1, and the line contains `is already taken`;
    - a `dist/index.html` without the meta returns 1, with a line containing `bbui-base-path`;
    - a directory at `mountedTemplate` returns 1, with the line `bbui: cannot read <that path>: EISDIR`;
    - a file at `legacyTemplate` prints the deprecation line;
    - `serve` answers `/healthz` until `waitForStop` resolves, then returns 0, and the port is free again;
    - `healthcheck` returns 0 against that running server, and 1 when nothing listens.
  - **`serve.test.ts`:** `stop()` resolves in under 1000 ms while a client holds a keep-alive connection.
- [ ] **Step 2: Run.** `./devctl run pnpm vitest run server/main.test.ts server/serve.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `startServer`, `healthcheck`, `main` and `bbui.ts`, then the build config.**
- [ ] **Step 4: Run** `make check`. Expected: PASS, and `dist-server/bbui.js` exists. `./devctl run node dist-server/bbui.js nope` exits 2 with the unknown-command line.
- [ ] **Step 5: Commit.** `feat(server): the bbui command, serve and healthcheck`

### Task 8: The runtime image on Node, without nginx

**Files:**
- Modify:
  - `Dockerfile`;
  - `vite.config.ts` (`base: './'`);
  - `docker/e2e-image.sh`;
  - `tests/e2e/serving.spec.ts`;
  - `Makefile`: `BBUI_BASE_PATH` joins `BBUI_VARS`. `tests/make/run-env.sh` is not touched: since #70 it reads every `BBUI_*` of the Dockerfile's `ENV` and checks that `make run` passes each one;
  - `README.md`.
- Create: `tests/e2e/base-path.spec.ts`
- Delete: `docker/nginx.conf`, `docker/bbui.conf`, `docker/security-headers.conf`

**Interfaces:**
- Consumes:
  - `dist-server/bbui.js` and its commands (Task 7);
  - the four security headers (Task 6);
  - the meta (Task 4).

- [ ] **Step 1: Write the failing tests.**
  - **`serving.spec.ts`** gains `a missing asset is not cached`: `GET /assets/index-gone.js` has `cache-control` `no-store`.
  - **`base-path.spec.ts`** is skipped unless `BASE_PATH_URL` is set:
    - `page.goto(`${BASE_PATH_URL}hosts/c017`)` shows the heading `c017` (level 1);
    - `quartz`, the cluster name of that container, is visible;
    - the first `Hosts` link (exact) leads to a URL matching `/\/webui\/bbui\/hosts/`;
    - a reload keeps the page.
- [ ] **Step 2: Run.** `make test-e2e-image`. Expected: FAIL. nginx sends `immutable` on the 404, and the base-path container does not exist yet.
- [ ] **Step 3: The runtime stage.** It replaces the nginx stage:
  - `FROM` the build stage's pinned `node:26-bookworm-slim`;
  - the same `LABEL`s;
  - `RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx`, because the runtime needs only `node`;
  - the same `BBUI_*` `ENV` defaults, plus `BBUI_BASE_PATH=/`, without the `NGINX_*` ones. `BBUI_LISTEN` stays out of `ENV`: `make run` maps port 8080 itself;
  - `COPY --from=build` of `/app/dist` and `/app/dist-server`, and `COPY docker/config.json.template /app/docker/config.json.template`;
  - `USER node`, `EXPOSE 8080`;
  - `HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 CMD ["node", "/app/dist-server/bbui.js", "healthcheck"]`;
  - `ENTRYPOINT ["node", "/app/dist-server/bbui.js"]`, `CMD ["serve"]`.
- [ ] **Step 4: The build.** `vite.config.ts` gets `base: './'`. Delete the three nginx files.
- [ ] **Step 5: `docker/e2e-image.sh`.**
  - The `docker exec … wget` calls become a `fetch_in <container> <url>` helper that runs `node -e` with `fetch` in the container.
  - It adds three containers:
    - `$base`, with `-e BBUI_BASE_PATH=/webui/bbui/ -e BBUI_CLUSTER_NAME=quartz`;
    - `$mounted`, with the `kpis` template at `/etc/bluebanquise-ui/config.json.template`, checked like `$kpi`;
    - `$kpi`, which stays on the legacy path. Its `docker logs` must contain `stops being read two releases from now`.
  - Playwright also gets `-e BASE_PATH_URL="http://$base:8080/webui/bbui/"`.
  - After Playwright, `docker stop "$good"` must take under 5 s, timed with `date +%s`.
  - The cleanup removes the new containers.
- [ ] **Step 6: Makefile and README.**
  - `BBUI_BASE_PATH` joins `BBUI_VARS`. `make test-make` then checks it is passed through, with no change to its script.
  - **README, Quick start:** unchanged.
  - **README, the image section:**
    - a Node server, `/healthz` and `/metrics`;
    - `BBUI_LISTEN` and `BBUI_BASE_PATH` in the variables;
    - templates are mounted at `/etc/bluebanquise-ui/config.json.template`. The nginx path still works for two releases, with a warning line;
    - `config.json` is rendered in memory, so the warning about `/tmp/config.json` goes.
  - **README, Phase 2:** "an nginx reverse proxy enabled by environment variables" becomes "a relay in BBUI's own server (the store spec)".
- [ ] **Step 7: Run.** `make check`, `make test-e2e` (the dev server with the relative base) and `make test-e2e-image`. Expected: PASS, the serving tests unchanged since Task 1 and `base-path.spec.ts` included.
- [ ] **Step 8: Commit.** `feat(server): run the image on the Node server, without nginx`

---

## Calls made in this plan

1. **The base path travels in the page, not in `config.json`.**
   - The spec says `config.json` "gains `mode` and `basePath`". The app needs the base before it can fetch `config.json`, and an unknown key raises the config warning. So the server writes the base into a `<meta>` of `index.html` and makes the asset URLs absolute.
   - `mode` lands in S3, with live mode.
   - There is no `<base>` element: it would re-point fragment links and the charts' `url(#…)` gradients.
2. **`/readyz` lands in S3.** In demo mode it would only repeat `/healthz`.
3. **`/metrics` in S1 has `bbui_http_requests_total` only.** The spec's other metrics come with the worker and the database they measure.
4. **No access log.** nginx wrote one. `/metrics` counts requests by route and code instead.
5. **A missing asset gets `no-store`.** nginx sent the year-long `immutable` header on it.
6. **The server bundle is a second Vite build** (`vite.server.config.ts`, SSR mode, nothing external). The image then needs no `node_modules`, and later server code can import `src/store/` without file extensions.
