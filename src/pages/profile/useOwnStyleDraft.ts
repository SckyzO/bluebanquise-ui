import { useState } from 'react';
import { usePreferences } from '../../app/preferencesContext';
import { useNodeMapStyle } from '../../app/useNodeMapStyle';
import { blocksSave, styleChanges, type NodeMapStyle } from '../../components/nodeMapStyle';

type Choice = 'site' | 'own';

export type OwnStyleDraft = {
  choice: Choice;
  draft: NodeMapStyle;
  dirty: boolean;
  /** As the bar counts them: taking a style of one's own is one. */
  changeCount: number;
  blocked: boolean;
  setDraft: (next: NodeMapStyle) => void;
  pick: (next: string) => void;
  /** Saves the draft. False when nothing was saved: not dirty, or the rule blocks it. */
  save: () => boolean;
  discard: () => void;
  askBack: boolean;
  confirmBack: () => void;
  cancelBack: () => void;
};

const same = (a: NodeMapStyle, b: NodeMapStyle) => styleChanges(a, b) === 0;

/**
 * The draft of each person's own node map style. It lives above the page's tabs, so a closed
 * tab keeps it. The draft applies on Save only: the rule can block a save, and the maps would
 * redraw at every pick otherwise.
 */
export function useOwnStyleDraft(): OwnStyleDraft {
  const { site, personal } = useNodeMapStyle();
  const { setPreference } = usePreferences();
  const [choice, setChoice] = useState<Choice>(personal === null ? 'site' : 'own');
  const [draft, setDraft] = useState<NodeMapStyle>(personal ?? site);
  const [askBack, setAskBack] = useState(false);

  const saved = personal ?? site;
  // With no own style saved yet, picking one is itself unsaved: Save keeps a copy of the site style.
  const changeCount =
    choice === 'own' ? (personal === null ? 1 : 0) + styleChanges(saved, draft) : 0;
  const dirty = changeCount > 0;
  const blocked = blocksSave(draft);

  // Another tab saved or dropped the own style: show it, unless a draft is open here.
  const [seen, setSeen] = useState(personal);
  if (seen !== personal) {
    setSeen(personal);
    // A draft is open when it differed from the style as this render's predecessor knew it.
    const open = choice === 'own' && (seen === null || !same(draft, seen));
    if (!open) {
      setChoice(personal === null ? 'site' : 'own');
      setDraft(personal ?? site);
    }
  }

  const save = () => {
    if (!dirty || blocked) return false;
    setPreference('nodeMapStyle', draft);
    return true;
  };

  const discard = () => {
    setDraft(saved);
    if (personal === null) setChoice('site');
  };

  const pick = (next: string) => {
    if (next === 'own') {
      setDraft(personal ?? site);
      setChoice('own');
    } else if (choice === 'own' && (personal !== null || !same(draft, site))) {
      setAskBack(true);
    } else {
      setChoice('site');
    }
  };

  const confirmBack = () => {
    if (personal !== null) setPreference('nodeMapStyle', null);
    setDraft(site);
    setChoice('site');
    setAskBack(false);
  };

  return {
    choice,
    draft,
    dirty,
    changeCount,
    blocked,
    setDraft,
    pick,
    save,
    discard,
    askBack,
    confirmBack,
    cancelBack: () => setAskBack(false),
  };
}
