import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// A small build output in the shape of Vite's, for the server tests.
export function writeFixtureDist(dir: string): void {
  mkdirSync(join(dir, 'assets'), { recursive: true });
  writeFileSync(
    join(dir, 'index.html'),
    '<!doctype html><html><head><meta name="bbui-base-path" content="/" />' +
      '<meta name="bbui-mode" content="demo" />' +
      '<meta name="bbui-tools" content="loki slurmrestd" />' +
      '<meta name="bbui-plans" content="yes" />' +
      '<meta name="bbui-demo-login" content="no" />' +
      '<script type="module" crossorigin src="./assets/index-abc.js"></script>' +
      '<link rel="stylesheet" crossorigin href="./assets/index-abc.css">' +
      '</head><body><div id="root"></div></body></html>'
  );
  writeFileSync(join(dir, 'assets', 'index-abc.js'), 'console.log("bbui");\n'.repeat(20));
  writeFileSync(join(dir, 'assets', 'index-abc.css'), 'body{margin:0}\n'.repeat(20));
  writeFileSync(join(dir, 'assets', 'font.woff2'), Buffer.from([0x77, 0x4f, 0x46, 0x32, 1, 2, 3]));
}
