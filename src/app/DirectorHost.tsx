import { toast } from '@sckyzo/cosmos-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import type { Director as DirectorModel } from '../sim/director';
import { Director } from './Director';
import { useDirectorState } from './directorContext';
import { useDirectorKeys } from './useDirectorKeys';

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
  const { pathname } = useLocation();
  const here = useRef(pathname);
  useEffect(() => {
    here.current = pathname;
  }, [pathname]);

  useEffect(() => {
    // Only a new step navigates: switching Follow on does not. A step on the page already open
    // leaves the URL as it is, so a host page keeps its tab.
    if (view === undefined || !director.getState().follow) return;
    if (view.split(/[?#]/)[0] === here.current) return;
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
