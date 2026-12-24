import { text } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';
import { LEGACY_TEMPLATE_PATH, TEMPLATE_PATH } from './http/configJson';
import { main, type Io, type Paths } from './main';
import { askHidden } from './terminal';

// Before any command: the database, its copies and its backups hold people's notes, and so do the
// unfinished ones, whose mode is only set at the end. The server writes no other file.
process.umask(0o077);

// The bundle sits in <appDir>/dist-server, next to dist/ and docker/.
const appDir = fileURLToPath(new URL('..', import.meta.url));

const paths: Paths = {
  dist: `${appDir}dist`,
  builtInTemplate: `${appDir}docker/config.json.template`,
  mountedTemplate: TEMPLATE_PATH,
  legacyTemplate: LEGACY_TEMPLATE_PATH,
};

// The listeners go up before main runs: as PID 1, Node drops a SIGTERM that nothing listens to, and
// `docker stop` while the server starts would end in a kill (exit 137). Before this line, while Node
// itself starts and loads the bundle, a signal is still lost: only `docker run --init` covers that.
const stopped = new Promise<void>((resolve) => {
  process.once('SIGTERM', () => resolve());
  process.once('SIGINT', () => resolve());
});

// The listeners above would swallow the signal that ends a command waiting for its input.
function endsOnSignal<T>(reading: Promise<T>): Promise<T> {
  void stopped.then(() => process.exit(130));
  return reading;
}

const io: Io = {
  out: (line) => console.log(line),
  err: (line) => console.error(line),
  waitForStop: () => stopped,
  input: {
    terminal: process.stdin.isTTY === true,
    ask: (prompt) => endsOnSignal(askHidden(prompt)),
    all: () => endsOnSignal(text(process.stdin)),
  },
};

process.exitCode = await main(process.argv.slice(2), process.env, io, paths);
