import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Reply } from './router';

// What the packs' handler and the control API share to read a write and to answer it. Each keeps
// its own limit on the body.

const JSON_TYPE = { 'Content-Type': 'application/json' };
// Python's json.loads takes UTF-8 bytes, a BOM first or not, and nothing that does not decode.
const utf8 = new TextDecoder('utf-8', { fatal: true });

export function send(
  res: ServerResponse,
  status: number,
  headers: Readonly<Record<string, string>>,
  body: string | Buffer
): void {
  res.writeHead(status, { ...headers, 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

export function sendJson(
  res: ServerResponse,
  { status, body }: Reply,
  headers: Readonly<Record<string, string>> = {}
): void {
  send(res, status, { ...JSON_TYPE, ...headers }, JSON.stringify(body));
}

/**
 * The body of a write, or null when it is longer than `maxBytes`. A longer body is still read to
 * its end, unkept: an answer sent before would leave it unread, and the connection would be reset.
 */
export async function readBody(req: IncomingMessage, maxBytes: number): Promise<Buffer | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size <= maxBytes) chunks.push(chunk);
  }
  return size <= maxBytes ? Buffer.concat(chunks) : null;
}

/** The JSON of a body, or undefined when it does not parse, as Flask's get_json(silent=True). */
export function parseJson(body: Buffer): unknown {
  try {
    return JSON.parse(utf8.decode(body));
  } catch (error) {
    // Not UTF-8 (TypeError), or not JSON (SyntaxError).
    if (error instanceof TypeError || error instanceof SyntaxError) return undefined;
    throw error;
  }
}
