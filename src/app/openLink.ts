import { toast } from '@sckyzo/cosmos-react';
import { useDirector } from './directorContext';

/**
 * Opens a link to a tool in a new tab. The demo has no tool to open: with a Director, a toast says
 * where the link would go. The URL comes from the configuration, which holds http and https only.
 */
export function useOpenLink(): (label: string, url: string) => void {
  const director = useDirector();
  return (label, url) => {
    if (director !== null) toast(label, { description: `Would open ${url}` });
    else window.open(url, '_blank', 'noopener,noreferrer');
  };
}
