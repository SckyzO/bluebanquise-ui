import { errorCode } from './relay/relay';

// What to set, at the end of a log line.
export const CHECK_URL = ': check BBUI_PACKS_URL';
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
