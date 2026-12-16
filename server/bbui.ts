import { fileURLToPath } from 'node:url';
import { LEGACY_TEMPLATE_PATH, TEMPLATE_PATH } from './http/configJson';
import { main, type Io, type Paths } from './main';

// The bundle sits in <appDir>/dist-server, next to dist/ and docker/.
const appDir = fileURLToPath(new URL('..', import.meta.url));

const paths: Paths = {
  dist: `${appDir}dist`,
  builtInTemplate: `${appDir}docker/config.json.template`,
  mountedTemplate: TEMPLATE_PATH,
  legacyTemplate: LEGACY_TEMPLATE_PATH,
};

const io: Io = {
  out: (line) => console.log(line),
  err: (line) => console.error(line),
  waitForStop: () =>
    new Promise((resolve) => {
      process.once('SIGTERM', () => resolve());
      process.once('SIGINT', () => resolve());
    }),
};

process.exitCode = await main(process.argv.slice(2), process.env, io, paths);
