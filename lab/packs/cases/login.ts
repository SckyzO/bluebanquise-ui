// What the packs of user_interface add to the login. Every pack has the same copy of it, and each
// daemon counts on its own: Slurm answers for the four, the last one asked.
import type { Client, Step } from '../client.ts';
import type { Situation } from './situation.ts';
import { get } from './steps.ts';

/** The packs' default, in `login` of users.yml. */
const MAX_FAILURES = 10;
const WRONG = get('/api/summary', 401, { password: 'x' });

/** As many wrong passwords as it takes, those of the cases before this one being counted too. */
async function failLogins(c: Client): Promise<void> {
  for (let i = 0; i < MAX_FAILURES; i += 1) {
    // The last ones may get the 429: the case that follows says whether it came.
    await c.get('', WRONG).catch(() => {});
  }
}

/** The address and the seconds change from one run to the next. */
const withoutAddress = (body: unknown): unknown => ({
  error: (body as { error: string }).error.replace(
    /from \S+, try again in \d+ seconds/,
    'from <address>, try again in <n> seconds'
  ),
});

const logout = (status: number, more: Partial<Step> = {}): Step =>
  get('/api/summary', status, { user: 'logout', ...more });

/** The last situation of the last pack: for five minutes, its daemon answers the runner nothing else. */
export const LOGIN: Situation<Client> = {
  name: 'login',
  real: { host: 'c001', prepare: async () => {} },
  lab: { host: 'c001', prepare: async () => {} },
  cases: [
    // What the Log out button of a page sends, then what the next page does.
    { name: 'logout-button', step: logout(200, { headers: { 'X-BlueBanquise-Logout': '1' } }) },
    { name: 'logout', step: logout(401) },
    {
      name: 'throttled',
      before: { real: failLogins, lab: failLogins },
      // A good login. On the lab, which has no limit, an unknown path is the shortest answer.
      step: get('/api/nope', 429, { keep: withoutAddress }),
    },
  ],
};
