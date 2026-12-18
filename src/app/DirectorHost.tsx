import { toast } from '@sckyzo/cosmos-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import type { Director as DirectorModel } from '../sim/director';
import { Director } from './Director';
import { useDirectorState } from './directorContext';
import { useDirectorKeys } from './useDirectorKeys';

/** A query's parameters in one order, so `?a=1&b=2` and `?b=2&a=1` read the same. */
const paramsOf = (query: string) =>
  [...new URLSearchParams(query)]
    .map(([key, value]) => `${key}=${value}`)
    .sort()
    .join('&');

/**
 * Whether the app shows a step's view already. A bare path is its page, whatever the parameters,
 * so a host page keeps its tab; a view that names parameters (a tab, a stage) is that URL. A bare
 * host view, `/hosts/c017`, is shown on every section of that host, so the Director keeps it.
 */
function onView(view: string, here: { pathname: string; search: string }): boolean {
  const [path, query = ''] = view.split('#')[0].split('?');
  const onHost = /^\/hosts\/[^/]+$/.test(path) && here.pathname.startsWith(`${path}/`);
  if (path !== here.pathname && !(query === '' && onHost)) return false;
  return query === '' || paramsOf(query) === paramsOf(here.search);
}

/**
 * The Director in the app: the card, hidden until Shift + D or `?director=1`, the keys that drive
 * it (they work with the card hidden), and the navigation to the page of each step while Follow is on.
 */
export function DirectorHost({ director }: { director: DirectorModel }) {
  const [params] = useSearchParams();
  const [shown, setShown] = useState(params.get('director') === '1');
  const [collapsed, setCollapsed] = useState(false);
  const navigate = useNavigate();
  const { scenario, step, error } = useDirectorState(director);
  const view = scenario?.steps[step]?.view;

  const toggle = useCallback(() => setShown((was) => !was), []);
  useDirectorKeys(director, toggle);

  useEffect(() => {
    if (error !== null) toast.error('Step refused', { description: error });
  }, [error]);

  // Where the app is, for the step effect below: it must not run again when the user moves on.
  const { pathname, search } = useLocation();
  const here = useRef({ pathname, search });
  useEffect(() => {
    here.current = { pathname, search };
  }, [pathname, search]);

  useEffect(() => {
    // Only a new step navigates: switching Follow on does not. A step on its view already leaves
    // the URL as it is.
    if (view === undefined || !director.getState().follow) return;
    if (onView(view, here.current)) return;
    void navigate(view);
  }, [director, scenario, step, view, navigate]);

  return shown ? (
    <Director
      director={director}
      collapsed={collapsed}
      onCollapse={setCollapsed}
      onClose={() => setShown(false)}
    />
  ) : null;
}
