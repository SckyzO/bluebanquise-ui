import { useState } from 'react';
import { usePreferences } from '../../app/preferencesContext';
import { useNodeMapStyle } from '../../app/useNodeMapStyle';
import { blocksSave, type NodeMapStyle } from '../../components/nodeMapStyle';

type Choice = 'site' | 'own';

export type OwnStyleDraft = {
  choice: Choice;
  draft: NodeMapStyle;
  dirty: boolean;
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

// Two styles are the same when they say the same thing, whatever the order of their keys.
const canonical = (value: unknown): unknown =>
  value !== null && typeof value === 'object'
    ? Object.fromEntries(
        Object.entries(value)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, inner]) => [key, canonical(inner)])
      )
    : value;
const same = (a: NodeMapStyle, b: NodeMapStyle) =>
  JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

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
  const dirty = choice === 'own' && (personal === null || !same(draft, personal));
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
