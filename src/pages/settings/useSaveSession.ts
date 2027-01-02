import { toast, type SaveState } from '@sckyzo/cosmos-react';
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { SAME_LOOK_REASON } from '../../components/nodeMapStyle';
import { SETTINGS_TAB_LABELS, firstErrorTab, type SettingsTab } from './settingsTabs';
import { isStyleField, type useConfigDraft } from './useConfigDraft';

// The id of a field's input, for the focus to come back to.
export const inputId = (field: string) => `config-${field}`;

/** What the last Save did, until the next edit: it saved, or it opened the tab of an error. */
type Outcome = { saved: true } | { failedOn: SettingsTab } | null;

/**
 * Save and Discard of the page's one draft, for the header, and what the form needs to keep the
 * focus right through them. A Save with a field in error saves nothing: it opens the first tab
 * that holds one, and the focus goes to its first field in red.
 */
export function useSaveSession(
  configDraft: ReturnType<typeof useConfigDraft>,
  tab: SettingsTab,
  setTab: (next: SettingsTab) => void
) {
  const { errors, allErrors, showErrors, dirty, save, discard, backToDeployed } = configDraft;
  const [outcome, setOutcome] = useState<Outcome>(null);
  const form = useRef<HTMLFormElement>(null);
  // Save and Discard leave the focus where it was, or remove the button that has it. It goes to
  // the field last edited, when the open tab still shows it, else to the first card of the open tab.
  const lastEdited = useRef<string | null>(null);
  const firstHeading = useRef<HTMLHeadingElement>(null);
  // The tab a failed Save opened: its panel is drawn once the tab is, and the focus waits for it.
  const focusOn = useRef<SettingsTab | null>(null);

  useEffect(() => {
    if (focusOn.current !== tab) return;
    focusOn.current = null;
    const red = form.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    (red ?? firstHeading.current)?.focus();
  }, [tab, outcome]);

  const settleFocus = () => {
    const field =
      lastEdited.current === null ? null : document.getElementById(inputId(lastEdited.current));
    (field ?? firstHeading.current)?.focus();
  };

  const onSave = () => {
    // A style error has no red field to focus: a field in error elsewhere is opened first.
    const fields = Object.fromEntries(Object.entries(allErrors).filter(([f]) => !isStyleField(f)));
    const target = firstErrorTab(Object.keys(fields).length > 0 ? fields : allErrors);
    if (target !== null) {
      focusOn.current = target;
      showErrors();
      setOutcome({ failedOn: target });
      if (target !== tab) setTab(target);
      return;
    }
    if (!save()) return;
    setOutcome({ saved: true });
    settleFocus();
    toast.success('Configuration saved');
  };

  const onDiscard = () => {
    // The focus settles once the draft is back: a row Discard removes cannot take it.
    flushSync(() => {
      discard();
      setOutcome(null);
    });
    settleFocus();
  };

  const failedOn = outcome !== null && 'failedOn' in outcome ? outcome.failedOn : null;
  const inError = Object.keys(errors);
  // A style error has no text field to be red: the reason names it.
  const reason =
    inError.length === 0
      ? null
      : inError.every(isStyleField)
        ? SAME_LOOK_REASON
        : failedOn === null
          ? 'Fix the fields in red to save'
          : `Fix the fields in red on ${SETTINGS_TAB_LABELS[failedOn]} to save`;
  const state: SaveState =
    outcome !== null && 'saved' in outcome
      ? 'saved'
      : failedOn !== null
        ? 'error'
        : dirty
          ? 'dirty'
          : 'idle';

  return {
    controls: { dirty, state, reason, onSave, onDiscard },
    form,
    firstHeading,
    onSave,
    /**
     * An edit: it ends what the last Save said, and the focus comes back to its field after Save or
     * Discard, or to the first card for a choice (`null`). A tab a failed Save was opening no longer
     * takes the focus when it shows.
     */
    edited: (field: string | null) => {
      lastEdited.current = field;
      focusOn.current = null;
      setOutcome(null);
    },
    backToDeployed: () => {
      backToDeployed();
      setOutcome(null);
    },
  };
}
