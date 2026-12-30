import { errorCode } from './relay/relay';

// What to set, at the end of a log line.
export const CHECK_URL = ': check BBUI_PACKS_URL';
/** The limit of a whole answer of a pack, which is long on a large cluster, in ms. */
export const ANSWER_LIMIT_MS = 30_000;

const UNKNOWN_AUTHORITY = [
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'UNABLE_TO_GET_ISSUER_CERT',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
];

/**
 * The line of a request to the packs that threw, `lateMs` being its limit when it is past, else
 * null. It never quotes the error: it may hold the login.
 */
export function failureLine(error: unknown, lateMs: number | null): string {
  if (lateMs !== null) return `the packs did not answer in ${lateMs / 1000} seconds${CHECK_URL}`;
  const code = errorCode(error);
  const line = `the packs do not answer: ${code}`;
  if (UNKNOWN_AUTHORITY.includes(code)) {
    return `${line}: set NODE_EXTRA_CA_CERTS to their certificate authority`;
  }
  if (code === 'CERT_HAS_EXPIRED') return `${line}: renew their certificate`;
  return line + CHECK_URL;
}

/** undefined for a text that is not JSON. */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * Whether an answer, `body` as `parseJson` reads it, is Apache's 404, for a pack that is not
 * installed: the 404 of a pack is in JSON.
 */
export const isNotInstalled = (status: number, body: unknown) =>
  status === 404 && body === undefined;
