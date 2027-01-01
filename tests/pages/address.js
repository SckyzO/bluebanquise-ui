// On GitHub Pages only, before the app starts: the 404 page of the site (overrides/404.html) sends an
// address of the demo here with its page after the #. This puts the address back, which the app reads.
// Anyone can write such a link: one that would leave the demo is left as it is.
(function () {
  const base = document.querySelector('meta[name="bbui-base-path"]').content;
  const { hash, origin } = window.location;
  if (!hash.startsWith('#/')) return;
  const { pathname, search, hash: anchor } = new URL(base + hash.slice(2), origin);
  if (pathname.startsWith(base)) window.history.replaceState(null, '', pathname + search + anchor);
})();
