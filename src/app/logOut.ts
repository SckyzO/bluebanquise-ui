/** What Log out sends: a user name that is nobody's, with a header, as the packs' own button does. */
const LOGOUT = 'logout';
const TIMEOUT_MS = 10_000;

/**
 * Has the browser keep the login of the user `logout` in place of the reader's, for BBUI and for the
 * packs. Resolves with whether the server said so: any other answer may have been for the reader's
 * login. Not `fetch`: its header does not replace the login that the browser keeps.
 */
export function sendLogOut(basePath: string): Promise<boolean> {
  return new Promise((resolve) => {
    const request = new XMLHttpRequest();
    request.open('GET', basePath, true, LOGOUT, LOGOUT);
    request.setRequestHeader('X-BlueBanquise-Logout', '1');
    request.responseType = 'json';
    request.timeout = TIMEOUT_MS;
    request.onloadend = () => {
      const { message } = (request.response ?? {}) as { message?: unknown };
      resolve(request.status === 200 && message === 'Logged out');
    };
    request.send();
  });
}
