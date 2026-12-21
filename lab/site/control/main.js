// @ts-check
import { startPage } from './page.js';
startPage({
  doc: document,
  fetch: (input, init) => window.fetch(input, init),
  every: (run, ms) => setInterval(run, ms),
});
