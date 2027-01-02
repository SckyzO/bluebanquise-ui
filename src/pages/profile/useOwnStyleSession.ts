import { toast } from '@sckyzo/cosmos-react';
import { useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { SAME_LOOK_REASON } from '../../components/nodeMapStyle';
import { useLastUsed } from '../settings/useLastUsed';
import type { ProfileTab } from './profileTabs';
import type { OwnStyleDraft } from './useOwnStyleDraft';

/**
 * Save and Discard of the own style, for the bar of the page, which every tab shows. Both remove
 * the bar, and the button that has the focus with it: it goes to the checked choice of the style,
 * or to the open tab when that is another one. A Save that the rule blocks opens the Node map tab.
 */
export function useOwnStyleSession(
  own: OwnStyleDraft,
  tab: ProfileTab,
  setTab: (next: ProfileTab) => void
) {
  const page = useRef<HTMLDivElement>(null);
  // Without the bar, whose own buttons are not what it must not cover.
  const panels = useRef<HTMLDivElement>(null);
  const choices = useRef<HTMLDivElement>(null);
  const { lastUsed, used } = useLastUsed(panels);
  // A blocked Save opened the tab of the style: its choices are drawn once the tab is.
  const opening = useRef(false);

  const settleFocus = () => {
    const target =
      choices.current?.querySelector<HTMLElement>('input:checked') ??
      page.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    target?.focus();
  };

  useEffect(() => {
    if (opening.current && tab === 'node-map') settleFocus();
    opening.current = false;
  }, [tab]);

  return {
    page,
    panels,
    choices,
    lastUsed,
    used,
    reason: own.blocked ? SAME_LOOK_REASON : null,
    onSave: () => {
      if (own.save()) {
        settleFocus();
        toast.success('Node map style saved');
      } else if (tab === 'node-map') settleFocus();
      else {
        opening.current = true;
        setTab('node-map');
      }
    },
    onDiscard: () => {
      // The focus settles once the choice is back: Discard may check the other one.
      flushSync(own.discard);
      settleFocus();
    },
  };
}
