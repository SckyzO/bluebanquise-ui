import type { IncomingMessage } from 'node:http';

/** A body that is refused. The message is for the user, and quotes nothing of it. */
export class BadBody extends Error {
  constructor(
    readonly status: 400 | 413,
    message: string
  ) {
    super(message);
  }
}

const utf8 = new TextDecoder('utf-8', { fatal: true });

function parse(body: Buffer): unknown {
  try {
    return JSON.parse(utf8.decode(body));
  } catch {
    throw new BadBody(400, 'The body is not valid JSON.');
  }
}

/** The JSON of a request's body, `limit` bytes at most. Rejects with a `BadBody`. */
export async function readJson(req: IncomingMessage, limit: number): Promise<unknown> {
  const tooLong = () => new BadBody(413, `The body is over ${limit} bytes.`);
  if (Number(req.headers['content-length']) > limit) throw tooLong();
  const body = await new Promise<Buffer>((resolve, reject) => {
    // The client has left: the answer goes nowhere.
    const cut = () => reject(new BadBody(400, 'The body did not come whole.'));
    // Its `close` may have passed already.
    if (req.destroyed) return cut();
    const chunks: Buffer[] = [];
    let size = 0;
    const take = (chunk: Buffer) => {
      size += chunk.length;
      if (size <= limit) return void chunks.push(chunk);
      req.off('data', take);
      reject(tooLong());
    };
    req.on('data', take);
    req.once('end', () => resolve(Buffer.concat(chunks)));
    req.once('error', cut);
    req.once('close', cut);
  });
  return parse(body);
}

const LINGER_MS = 2000;

/**
 * Lets the client finish a body that nobody reads, for 2 s at most. A connection closed under a
 * client still sending is reset, and the reset may take the answer with it.
 */
export function drain(req: IncomingMessage): Promise<void> {
  return new Promise((resolve) => {
    if (req.destroyed || req.readableEnded) return resolve();
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, LINGER_MS);
    req.once('end', done);
    req.once('close', done);
    req.resume();
  });
}
