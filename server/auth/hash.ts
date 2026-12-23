import {
  createHash,
  pbkdf2,
  randomInt,
  scrypt,
  timingSafeEqual,
  type ScryptOptions,
} from 'node:crypto';
import { promisify } from 'node:util';

// Werkzeug password hashes, checked the way the BlueBanquise packs check them
// (Werkzeug 3.1.9 `security.check_password_hash`, `webui_auth.password_ok`).

// promisify drops the overload that takes options.
const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: string,
  keylen: number,
  options: ScryptOptions
) => Promise<Buffer>;
const pbkdf2Async = promisify(pbkdf2);

const INVALID_HASH = 'WebUI user has an invalid password_hash, see bluebanquise_webui_users';

/**
 * A Werkzeug scrypt hash of `unknown user`. A login for a name that is not in the users files is
 * checked against it, so that the answer takes as long as for a real user.
 */
export const UNKNOWN_USER_HASH =
  'scrypt:32768:8:1$V9HetKmIv83kHlGI$98107cd661414fcd5c3634a68dc0da56cc285b914a127e5f3bf030f7517fdce575642474e61ac9b2d6cb0e4c250e7d2ab23dab1fe076d3831fd9f0c63028b957';

/** The hex of the derived key, from a method such as `scrypt:32768:8:1` or `pbkdf2:sha256:1000`. */
async function derive(method: string, salt: string, password: string): Promise<string> {
  const [name, ...args] = method.split(':');
  if (name === 'scrypt') {
    // Werkzeug's defaults are 32768:8:1; with parameters, all three are decimal integers.
    if (args.length !== 0 && args.length !== 3) throw new Error('scrypt parameters');
    const [N = 32768, r = 8, p = 1] = args.map(parseDecimal);
    // Werkzeug sets maxmem itself: Node's default of 32 MiB refuses Werkzeug's own default.
    const key = await scryptAsync(password, salt, 64, { N, r, p, maxmem: 132 * N * r * p });
    return key.toString('hex');
  }
  if (name === 'pbkdf2') {
    if (args.length > 2) throw new Error('pbkdf2 parameters');
    // Werkzeug 3.1: sha256, 1 000 000 iterations.
    const digest = args[0] ?? 'sha256';
    const iterations = args[1] === undefined ? 1_000_000 : parseDecimal(args[1]);
    // The key is as long as the digest.
    const length = createHash(digest).digest().length;
    return (await pbkdf2Async(password, salt, iterations, length, digest)).toString('hex');
  }
  throw new Error('method');
}

function parseDecimal(text: string): number {
  if (!/^\d+$/.test(text)) throw new Error('not a decimal integer');
  return Number(text);
}

const SALT_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** A Werkzeug hash of `password` for a users file, with Werkzeug's default method. */
export async function hashPassword(password: string): Promise<string> {
  const method = 'scrypt:32768:8:1';
  const salt = Array.from({ length: 16 }, () => SALT_CHARS[randomInt(SALT_CHARS.length)]).join('');
  return `${method}$${salt}$${await derive(method, salt, password)}`;
}

/**
 * Whether `password` matches a Werkzeug hash (`method$salt$hex`). A hash that is not in that form,
 * or whose hex has another length, is false with no line; a hash that cannot be derived (unknown
 * method or digest, wrong parameters) is false and `log` gets one line saying so. The derivation
 * runs on Node's thread pool.
 */
export async function verifyPassword(
  hash: string,
  password: string,
  log: (line: string) => void
): Promise<boolean> {
  const first = hash.indexOf('$');
  const second = first < 0 ? -1 : hash.indexOf('$', first + 1);
  if (second < 0) return false;
  const method = hash.slice(0, first);
  const salt = hash.slice(first + 1, second);
  const expected = Buffer.from(hash.slice(second + 1));
  let derived: Buffer;
  try {
    derived = Buffer.from(await derive(method, salt, password));
  } catch {
    log(INVALID_HASH);
    return false;
  }
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}
