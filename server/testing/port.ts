import { createServer } from 'node:net';

// The kernel gives port 0 and outgoing connections a port from 32768 up. A port from there could go
// to another test file between this probe and its use.
const FIRST = 20000;
const COUNT = 10000;

// A port nothing listens on right now.
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const port = FIRST + Math.floor(Math.random() * COUNT);
    const probe = createServer();
    probe.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE') resolve(freePort());
      else reject(error);
    });
    probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(port)));
  });
}
