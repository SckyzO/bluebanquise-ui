import { SearchInput } from '@sckyzo/cosmos-react';
import type { ComponentProps } from 'react';

/**
 * The search of a list: the last of its line of filters, at the right of the page and 288 px wide,
 * or the whole width on a phone. The `/` key reaches it. `AppTable` takes its text as `search`.
 */
export function ListSearch(
  props: Omit<ComponentProps<typeof SearchInput>, 'className'> & {
    'aria-label': string;
  }
) {
  return <SearchInput data-shortcut-filter="" className="ms-auto w-full sm:w-72" {...props} />;
}
