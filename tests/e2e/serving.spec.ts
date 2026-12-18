import { expect, test } from '@playwright/test';

// Pins how the runtime image serves the app: cache rules, security headers, the client-side
// route fallback, 404s for missing assets and gzip. Skipped against the dev server.
const SECURITY = {
  'content-security-policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
};
const skipReason = 'E2E_IMAGE is only set by make test-e2e-image';

test('the app page is revalidated and carries the security headers', async ({ request }) => {
  test.skip(process.env.E2E_IMAGE === undefined, skipReason);
  const res = await request.get('/');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toMatch(/^text\/html/);
  expect(res.headers()['cache-control']).toBe('no-cache');
  expect(res.headers()).toMatchObject(SECURITY);
});

test('a client-side route falls back to the app page', async ({ request }) => {
  test.skip(process.env.E2E_IMAGE === undefined, skipReason);
  const res = await request.get('/hosts/c017');
  expect(res.status()).toBe(200);
  expect(res.headers()['cache-control']).toBe('no-cache');
  expect(await res.text()).toContain('<div id="root">');
  // A host's section is a path of its own, served the same.
  const section = await request.get('/hosts/c017/probes');
  expect(section.status()).toBe(200);
  expect(section.headers()['cache-control']).toBe('no-cache');
  expect(await section.text()).toContain('<div id="root">');
});

test('hashed assets are immutable for a year', async ({ request }) => {
  test.skip(process.env.E2E_IMAGE === undefined, skipReason);
  const page = await (await request.get('/')).text();
  const script = page.match(/assets\/index-[\w-]+\.js/)?.[0];
  const res = await request.get(`/${script}`);
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toMatch(/javascript/);
  expect(res.headers()['cache-control']).toBe('public, max-age=31536000, immutable');
  expect(res.headers()).toMatchObject(SECURITY);
});

test('config.json is never cached', async ({ request }) => {
  test.skip(process.env.E2E_IMAGE === undefined, skipReason);
  const res = await request.get('/config.json');
  expect(res.headers()['content-type']).toMatch(/^application\/json/);
  expect(res.headers()['cache-control']).toBe('no-store');
  expect(res.headers()).toMatchObject(SECURITY);
});

test('a missing asset is a 404, never the app page', async ({ request }) => {
  test.skip(process.env.E2E_IMAGE === undefined, skipReason);
  const res = await request.get('/assets/index-gone.js');
  expect(res.status()).toBe(404);
  expect(await res.text()).not.toContain('<div id="root">');
  expect(res.headers()).toMatchObject(SECURITY);
});

test('a missing asset is not cached', async ({ request }) => {
  test.skip(process.env.E2E_IMAGE === undefined, skipReason);
  const res = await request.get('/assets/index-gone.js');
  expect(res.headers()['cache-control']).toBe('no-store');
});

test('scripts are gzipped for a browser that accepts it', async ({ request }) => {
  test.skip(process.env.E2E_IMAGE === undefined, skipReason);
  const page = await (await request.get('/')).text();
  const script = page.match(/assets\/index-[\w-]+\.js/)?.[0];
  const res = await request.get(`/${script}`, { headers: { 'accept-encoding': 'gzip' } });
  expect(res.headers()['content-encoding']).toBe('gzip');
});
