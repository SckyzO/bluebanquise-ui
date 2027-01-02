import { PageHeader } from '@sckyzo/cosmos-react';
import type { ComponentProps, ReactNode } from 'react';

/**
 * The head of every page: its title and its sentence, then its controls at the end of the line, in
 * one order whatever the page. What sets the page comes first (`settings`), then the links to a tool
 * (`links`), then what acts (`actions`), and last the one filled button, for what is done the most
 * here (`main`). Each is 36 px high, the size `md` of Cosmos.
 */
export function PageHead({
  settings,
  links,
  actions,
  main,
  ...head
}: Omit<ComponentProps<typeof PageHeader>, 'as' | 'actions'> & {
  settings?: ReactNode;
  links?: ReactNode;
  actions?: ReactNode;
  main?: ReactNode;
}) {
  const has = [settings, links, actions, main].some(Boolean);
  return (
    <PageHeader
      {...head}
      as="h1"
      actions={
        has && (
          <>
            {settings}
            {links}
            {actions}
            {main}
          </>
        )
      }
    />
  );
}
