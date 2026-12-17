// The server rewrites this meta when the app is served under a sub-path. Anything that is
// not a plain absolute path ending in a slash falls back to the root, so the value cannot
// smuggle a scheme or a host into the fetch URL.
const BASE_PATH = /^\/([A-Za-z0-9._~-]+\/)*$/;

export function readBasePath(doc: Document): string {
  const content = doc.querySelector('meta[name="bbui-base-path"]')?.getAttribute('content');
  return content !== null && content !== undefined && BASE_PATH.test(content) ? content : '/';
}

// React Router wants the basename without its trailing slash.
export function routerBasename(basePath: string): string {
  return basePath === '/' ? '/' : basePath.slice(0, -1);
}
