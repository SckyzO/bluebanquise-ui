import { Link, type LinkProps } from '@sckyzo/cosmos-react';
import { ArrowRight } from 'lucide-react';
import { Children, isValidElement } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { withTab, type HostTab } from './tabs';

/**
 * A link to a tab of the host page. Its `href` keeps the other parameters (`range`), so a
 * middle-click, or a click with a modifier, opens that tab on the same range, as any link does. A
 * plain click stays on the page and hands the tab to `onTab`, which moves the focus.
 *
 * A link of text is drawn as a card header's link: 12 px, with a trailing arrow hidden from
 * assistive technology, so its name stays its text. A link that brings its own icon among its
 * children (the drift line's cross) gets neither: it keeps the look its caller gives it. `hash`
 * ends the `href` with `#hash`.
 */
export function TabLink({
  tab,
  onTab,
  hash,
  className,
  children,
  ...props
}: Omit<LinkProps, 'href' | 'onClick'> & {
  tab: HostTab;
  onTab(tab: HostTab): void;
  hash?: string;
}) {
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const search = withTab(params, tab).toString();
  const anchor = hash === undefined ? '' : `#${hash}`;
  const ownIcon = Children.toArray(children).some(isValidElement);
  return (
    <Link
      {...props}
      className={ownIcon ? className : ['text-xs', className].filter(Boolean).join(' ')}
      href={`${search === '' ? pathname : `${pathname}?${search}`}${anchor}`}
      onClick={(e) => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        onTab(tab);
      }}
    >
      {children}
      {!ownIcon && <ArrowRight aria-hidden className="size-3.5" />}
    </Link>
  );
}
