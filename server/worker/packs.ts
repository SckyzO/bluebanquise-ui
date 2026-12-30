// The packs and the federator, asked by the worker with its own account.
import { PLAN_USER } from '../../src/store/plans';
import {
  ANSWER_LIMIT_MS,
  CHECK_URL,
  failureLine,
  isNotInstalled,
  parseJson,
} from '../packsFailure';

export type WorkerPack = 'cluster' | 'supervision' | 'slurm';

/**
 * `silent`: no answer to act on, and why, in one line with no address and no password. `notFound`: a
 * 404 that is not the pack's.
 */
export type Answer<T> = { status: number; body: T } | { silent: string; notFound?: true };

export type PackClient = {
  get<T>(pack: WorkerPack, path: string): Promise<Answer<T>>;
  /**
   * Asks a pack to change something. After a silent answer, it may have been done all the same,
   * unless `isOwnSilence`: the login or its level was refused, or nothing was sent, since `mayWrite`
   * said no or the password could not be read.
   */
  send<T>(
    method: 'POST' | 'DELETE',
    pack: WorkerPack,
    path: string,
    body: unknown
  ): Promise<Answer<T>>;
  /** Why the account cannot be used, for /status; null while it can. */
  fault(): Fault | null;
};

/** `since`: when the account could last not be used any more, whatever the reasons since, ms. */
export type Fault = { why: string; since: number };

/** The packs count the failed logins of an address, which the pages' writes may share. */
const REFUSED_WAIT_MS = 5 * 60_000;
/** What a pack says, rather than Apache or a pack in trouble, when it comes in JSON. */
const ANSWERS = [200, 202, 400, 404, 409];

const LOGIN_REFUSED = `The packs refused the login of ${PLAN_USER}.`;
const LEVEL_TOO_LOW = `${PLAN_USER} needs the operator level.`;
const FILE = 'BBUI_SERVICE_PASSWORD_FILE';
const CUT_OFF = 'BBUI was frozen, or cut off from its database.';

/** Whether a silence comes from BBUI or its account, and not from the pack: it is then a sentence. */
export const isOwnSilence = (silent: string): boolean =>
  [LOGIN_REFUSED, LEVEL_TOO_LOW, CUT_OFF].includes(silent) || silent.startsWith(FILE);

/** The level that a question needs: every other one is an operator's. */
const levelOf = (pack: WorkerPack, path: string): 'viewer' | 'operator' =>
  path === 'api/summary' || pack === 'cluster' ? 'viewer' : 'operator';

type Deps = {
  packsUrl: string;
  service: { passwordFile: string };
  fetch: typeof globalThis.fetch;
  readFile(path: string): string;
  /** A clock that nobody sets back, in ms. */
  now(): number;
  /** The time of day, ms. */
  timeOfDay(): number;
  /** Whether this server is still the one that changes the packs. */
  mayWrite(): boolean;
  log(line: string): void;
  /** Gives up the calls under way. */
  stop: AbortSignal;
};

/** What a call sends: nothing more than its login for a read. */
type Write = { method: 'POST' | 'DELETE'; body: unknown };

export function createPackClient(deps: Deps): PackClient {
  const { packsUrl, service, fetch, readFile, now, timeOfDay, mayWrite, log, stop } = deps;
  let password = '';
  let fileFault: string | null = null;
  /** When each pack last refused the password of now. It goes once that pack takes it. */
  const refused = new Map<WorkerPack, number>();
  /** The packs that refuse the account a level, `slurm operator` for one. */
  const forbidden = new Set<string>();
  /** As of the last call, and as the log said it. */
  let fault: Fault | null = null;

  const reason = () =>
    fileFault ?? (refused.size > 0 ? LOGIN_REFUSED : forbidden.size > 0 ? LEVEL_TOO_LOW : null);

  function logChange(): void {
    const why = reason();
    if (why === (fault?.why ?? null) || stop.aborted) return;
    if (why !== null) log(`the worker cannot use the account of the packs: ${why}`);
    else log('the worker can use the account of the packs again');
    fault = why === null ? null : { why, since: fault?.since ?? timeOfDay() };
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

  async function ask<T>(pack: WorkerPack, path: string, write?: Write): Promise<Answer<T>> {
    const used = password;
    const login = Buffer.from(`${PLAN_USER}:${used}`).toString('base64');
    const timeout = AbortSignal.timeout(ANSWER_LIMIT_MS);
    let status: number;
    let text: string;
    try {
      const response = await fetch(`${packsUrl}/${pack}/${path}`, {
        // Followed, a redirect would take the login to an address nobody configured.
        redirect: 'manual',
        headers: {
          Accept: 'application/json',
          Authorization: `Basic ${login}`,
          ...(write && { 'Content-Type': 'application/json' }),
        },
        ...(write && { method: write.method, body: JSON.stringify(write.body) }),
        signal: AbortSignal.any([timeout, stop]),
      });
      ({ status } = response);
      text = await response.text();
    } catch (error) {
      if (stop.aborted) return { silent: 'the worker stops' };
      return { silent: failureLine(error, timeout.aborted ? ANSWER_LIMIT_MS : null) };
    }
    const body = parseJson(text);
    // Another call may have read a new password since.
    const isCurrent = used === password;
    if (status === 401) {
      if (isCurrent) refused.set(pack, now());
      return { silent: LOGIN_REFUSED };
    }
    const isOfPack = body !== undefined && (status === 403 || ANSWERS.includes(status));
    const isGone = isNotInstalled(status, body);
    // A pack that is gone refuses nobody.
    if (isCurrent && (isOfPack || isGone)) refused.delete(pack);
    const level = levelOf(pack, path);
    if (isOfPack && status === 403) {
      if (isCurrent) forbidden.add(`${pack} ${level}`);
      return { silent: LEVEL_TOO_LOW };
    }
    if (isCurrent && (isOfPack || isGone)) {
      forbidden.delete(`${pack} viewer`);
      if (isGone || level === 'operator') forbidden.delete(`${pack} operator`);
    }
    if (isOfPack) return { status, body: body as T };
    if (status === 200) return { silent: `the packs did not answer in JSON${CHECK_URL}` };
    const silent = `the packs answered ${status}${CHECK_URL}`;
    return isGone ? { silent, notFound: true } : { silent };
  }

  async function call<T>(pack: WorkerPack, path: string, write?: Write): Promise<Answer<T>> {
    readPassword();
    // One refusal holds them all: they read the same users.
    const isHeld = [...refused.values()].some((at) => now() - at < REFUSED_WAIT_MS);
    const silent = fileFault ?? (isHeld ? LOGIN_REFUSED : null);
    if (silent !== null) {
      logChange();
      return { silent };
    }
    // The last thing before the call: a server may freeze at any time.
    if (write && !mayWrite()) return { silent: CUT_OFF };
    const answer = await ask<T>(pack, path, write);
    logChange();
    return answer;
  }

  return {
    get: (pack, path) => call(pack, path),
    send: (method, pack, path, body) => call(pack, path, { method, body }),
    fault: () => fault,
  };
}
