// What the lab tests share. `make lab-test` runs them in the runner of lab/compose.test.yml, on the
// lab's network, which sets LAB_HTTP and LAB_SITE.

function setting(name: string): string {
  const value = process.env[name];
  if (value === undefined) {
    throw new Error(`${name} is not set: run the lab tests with \`make lab-test\`.`);
  }
  return value;
}

/** Apache, in front of the packs: `http://apache`. */
export const HTTP = setting('LAB_HTTP');
/** The site's management host, where the packs and slurmrestd listen: `mg1`. */
export const SITE = setting('LAB_SITE');

/** The lab's accounts, from the header of lab/users/users.yml. */
export const PASSWORDS: Record<'alice' | 'jdoe' | 'mlefevre' | 'akim', string> = {
  alice: 'alice-lab',
  jdoe: 'jdoe-lab',
  mlefevre: 'mlefevre-lab',
  akim: 'akim-lab',
};

type CallOptions = {
  /** Logs in with Basic, with `password`. */
  user?: string;
  password?: string;
  method?: string;
  /** Sent as JSON. */
  json?: unknown;
  /** Sent as a form, as it is. */
  form?: string;
  headers?: Record<string, string>;
};

/** A request, as BBUI or a browser sends it. */
export function call(url: string, options: CallOptions = {}): Promise<Response> {
  const { user, password, method = 'GET', json, form } = options;
  const headers: Record<string, string> = { ...options.headers };
  if (user !== undefined) {
    if (password === undefined) throw new Error(`no password given for ${user}`);
    headers.Authorization = `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;
  }
  let body: string | undefined;
  if (json !== undefined) {
    body = JSON.stringify(json);
    headers['Content-Type'] = 'application/json';
  } else if (form !== undefined) {
    body = form;
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
  }
  return fetch(url, { method, headers, body });
}
