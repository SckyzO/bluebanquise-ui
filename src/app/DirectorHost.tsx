import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import type { Director as DirectorModel } from '../sim/director';
import { Director } from './Director';
import { useDirectorState } from './directorContext';
import { useDirectorKeys } from './useDirectorKeys';

/**
 * The Director in the app: the panel, hidden until Shift + D or `?director=1`, the keys that drive
 * it, and the navigation to the page of each step while Follow is on.
 */
export function DirectorHost({ director }: { director: DirectorModel }) {
  const [params] = useSearchParams();
  const [open, setOpen] = useState(params.get('director') === '1');
  const navigate = useNavigate();
  const { scenario, step } = useDirectorState(director);
  const view = scenario?.steps[step]?.view;

  const toggle = useCallback(() => setOpen((was) => !was), []);
  useDirectorKeys(director, open, toggle);

  useEffect(() => {
    // Only a new step navigates: switching Follow on does not.
    if (view !== undefined && director.getState().follow) void navigate(view);
  }, [director, scenario, step, view, navigate]);

  return <Director director={director} open={open} onClose={() => setOpen(false)} />;
}
