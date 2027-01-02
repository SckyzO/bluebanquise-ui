import { useMatch, useNavigate } from 'react-router';
import { useRole } from '../../app/role';
import { fold } from '../../data/nodeset';
import { pageOf } from '../table/pageOf';

/** What opens the page of these nodes, and closes the dialog; null when there is none to open. */
export function useOpen(onClose: () => void) {
  const navigate = useNavigate();
  const { canRead } = useRole();
  // The host whose page is under the dialog: "Open c017" there would open the page already shown.
  const here = useMatch('/hosts/:name/*')?.params.name;
  return (hosts: string[]): (() => void) | null => {
    const page = pageOf(hosts, fold(hosts), canRead);
    if (page === null || (hosts.length === 1 && hosts[0] === here)) return null;
    return () => {
      onClose();
      void navigate(page);
    };
  };
}
