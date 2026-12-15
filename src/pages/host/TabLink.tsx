import { Link, type LinkProps } from '@sckyzo/cosmos-react';
import { useLocation, useSearchParams } from 'react-router';
import { withTab, type HostTab } from './tabs';

/**
 * A link to a tab of the host page. Its `href` keeps the other parameters (`range`), so a
 * middle-click, or a click with a modifier, opens that tab on the same range, as any link does. A
 * plain click stays on the page and hands the tab to `onTab`, which moves the focus.
 */
export function TabLink({
  tab,
  onTab,
  ...props
}: Omit<LinkProps, 'href' | 'onClick'> & { tab: HostTab; onTab(tab: HostTab): void }) {
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const search = withTab(params, tab).toString();
  return (
    <Link
      {...props}
      href={search === '' ? pathname : `${pathname}?${search}`}
      onClick={(e) => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        onTab(tab);
      }}
    />
  );
}
