import { Link, type LinkProps } from '@sckyzo/cosmos-react';
import { ArrowRight } from 'lucide-react';
import { Children, isValidElement } from 'react';
import { useMatch, useSearchParams } from 'react-router';
import { sectionHref, type HostSection } from './sections';

/**
 * A link to a section of the host page. Its `href` keeps the other parameters (`range`), and the
 * router's link does the rest: a plain click pushes the entry, so Back works, and a click with a
 * modifier, or a middle-click, is the browser's.
 *
 * A link of text is drawn as a card header's link: 12 px, with a trailing arrow hidden from
 * assistive technology, so its name stays its text. A link that brings its own icon among its
 * children (the drift line's cross) gets neither: it keeps the look its caller gives it. `toParams`
 * makes the parameters of the section out of those of the page, which it has as they are without it.
 * `hash` ends the `href` with `#hash`.
 */
export function SectionLink({
  section,
  toParams = (params) => params,
  hash,
  className,
  children,
  ...props
}: Omit<LinkProps, 'href'> & {
  section: HostSection;
  toParams?: (params: URLSearchParams) => URLSearchParams;
  hash?: string;
}) {
  const name = useMatch('/hosts/:name/*')?.params.name;
  const [params] = useSearchParams();
  if (name === undefined) throw new Error('SectionLink is for the host page');
  const ownIcon = Children.toArray(children).some(isValidElement);
  return (
    <Link
      {...props}
      className={ownIcon ? className : ['text-xs', className].filter(Boolean).join(' ')}
      href={sectionHref(name, section, toParams(params), hash)}
    >
      {children}
      {!ownIcon && <ArrowRight aria-hidden className="size-3.5" />}
    </Link>
  );
}
