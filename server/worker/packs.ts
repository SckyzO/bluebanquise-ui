// The packs and the federator, asked by the worker with its own account.
import { PLAN_USER } from '../../src/store/plans';
import { CHECK_URL, failureLine } from '../packsFailure';

export type WorkerPack = 'cluster' | 'supervision' | 'slurm';

/**
 * `silent`: no answer to act on, and why, in one line with no address and no password. `notFound`: a
 * 404 that is not the pack's.
 */
export type Answer<T> = { status: number; body: T } | { silent: string; notFound?: true };

export type PackClient = {
  get<T>(pack: WorkerPack, path: string): Promise<Answer<T>>;
  /** Why the account cannot be used, for /status; null while it can. */
  fault(): string | null;
};

/** For the whole answer, which is long on a large cluster. */
const TIMEOUT_MS = 30_000;
/** The packs count the failed logins of an address, which the pages' writes may share. */
const REFUSED_WAIT_MS = 5 * 60_000;
/** What a pack says, rather than Apache or a pack in trouble, when it comes in JSON. */
const ANSWERS = [200, 202, 400, 404, 409];

const LOGIN_REFUSED = `The packs refused the login of ${PLAN_USER}.`;
const LEVEL_TOO_LOW = `${PLAN_USER} needs the operator level.`;
const FILE = 'BBUI_SERVICE_PASSWORD_FILE';

type Deps = {
  packsUrl: string;
  service: { passwordFile: string };
  fetch: typeof globalThis.fetch;
  readFile(path: string): string;
  /** A clock that nobody sets back, in ms. */
  now(): number;
  log(line: string): void;
  /** Gives up the calls under way. */
  stop: AbortSignal;
};

/** undefined for a text that is not JSON. */
function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function createPackClient(deps: Deps): PackClient {
  const { packsUrl, service, fetch, readFile, now, log, stop } = deps;
  let password = '';
  let fileFault: string | null = null;
  /** When each pack last refused the password of now. It goes once that pack takes it. */
  const refused = new Map<WorkerPack, number>();
  /** The questions refused to the level of the account. */
  const forbidden = new Set<string>();
  let logged: string | null = null;

  const fault = () =>
    fileFault ?? (refused.size > 0 ? LOGIN_REFUSED : forbidden.size > 0 ? LEVEL_TOO_LOW : null);

  function logChange(): void {
    const current = fault();
    if (current === logged || stop.aborted) return;
    if (current !== null) log(`the worker cannot use the account of the packs: ${current}`);
    else log('the worker can use the account of the packs again');
    logged = current;
  }

  /** Reads the file again, before each call: a secret may be replaced while BBUI runs. */
  function readPassword(): void {
    let text: string;
    try {
      // As `bbui hash-password` reads it: the end of line of an editor is not part of it.
      text = readFile(service.passwordFile).replace(/\r?\n$/, '');
      fileFault = text === '' ? `${FILE} is empty.` : null;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? 'unknown error';
      fileFault = `${FILE} cannot be read: ${code}.`;
      return;
    }
    if (text === password) return;
    password = text;
    refused.clear();
  }

  async function ask<T>(pack: WorkerPack, path: string): Promise<Answer<T>> {
    const url = `${packsUrl}/${pack}/${path}`;
    const used = password;
    const login = Buffer.from(`${PLAN_USER}:${used}`).toString('base64');
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    let status: number;
    let text: string;
    try {
      const response = await fetch(url, {
        // Followed, a redirect would take the login to an address nobody configured.
        redirect: 'manual',
        headers: { Accept: 'application/json', Authorization: `Basic ${login}` },
        signal: AbortSignal.any([timeout, stop]),
      });
      ({ status } = response);
      text = await response.text();
    } catch (error) {
      if (stop.aborted) return { silent: 'the worker stops' };
      return { silent: failureLine(error, timeout.aborted ? TIMEOUT_MS : null) };
    }
    const body = parse(text);
    // Another call may have read a new password since.
    const isCurrent = used === password;
    if (status === 401) {
      if (isCurrent) refused.set(pack, now());
      return { silent: LOGIN_REFUSED };
    }
    const isOfPack = body !== undefined && (status === 403 || ANSWERS.includes(status));
    // A pack that is gone refuses nobody.
    if (isCurrent && (isOfPack || status === 404)) refused.delete(pack);
    if (isOfPack && status === 403) {
      if (isCurrent) forbidden.add(url);
      return { silent: LEVEL_TOO_LOW };
    }
    if (isOfPack) {
      if (isCurrent) forbidden.delete(url);
      return { status, body: body as T };
    }
    if (status === 200) return { silent: `the packs did not answer in JSON${CHECK_URL}` };
    const silent = `the packs answered ${status}${CHECK_URL}`;
    return status === 404 ? { silent, notFound: true } : { silent };
  }

  return {
    async get(pack, path) {
      readPassword();
      // One refusal holds them all: they read the same users.
      const isHeld = [...refused.values()].some((at) => now() - at < REFUSED_WAIT_MS);
      const silent = fileFault ?? (isHeld ? LOGIN_REFUSED : null);
      if (silent !== null) {
        logChange();
        return { silent };
      }
      const answer = await ask<never>(pack, path);
      logChange();
      return answer;
    },
    fault,
  };
}
