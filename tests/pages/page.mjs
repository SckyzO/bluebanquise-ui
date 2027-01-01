// Runs in the runtime image, beside its server: prints the page of the demo, as the server gives it,
// made ready for GitHub Pages, which sends none of its headers. A meta holds the content policy, but
// for frame-ancestors, which a browser only takes from a header.
// Usage: node page.mjs <base path>
const base = process.argv[2];
const answer = await fetch(`http://127.0.0.1:8080${base}`);
if (!answer.ok) throw new Error(`the server answers ${answer.status} for ${base}`);

function insert(html, before, lines) {
  const parts = html.split(before);
  if (parts.length !== 2) throw new Error(`index.html has no single ${before}`);
  return parts.join(`${lines.join('\n    ')}\n    ${before}`);
}

const policy = answer.headers
  .get('content-security-policy')
  .split('; ')
  .filter((rule) => !rule.startsWith('frame-ancestors'))
  .join('; ');
// Before all that it rules.
let page = insert(await answer.text(), '<meta name="viewport"', [
  `<meta http-equiv="Content-Security-Policy" content="${policy}" />`,
  `<meta name="referrer" content="${answer.headers.get('referrer-policy')}" />`,
]);
// After the meta of the base path, which it reads. The app is a module: it runs later.
page = insert(page, '<title>', [`<script src="${base}address.js"></script>`]);
process.stdout.write(page);
