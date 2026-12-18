import { ConfirmationModal, FormFooter, RadioGroup, UnsavedIndicator } from '@sckyzo/cosmos-react';
import { useEffect, useRef, useState } from 'react';
import { usePreferences } from '../../app/preferencesContext';
import { useNodeMapStyle } from '../../app/useNodeMapStyle';
import {
  blocksSave,
  editedCount,
  PRESETS,
  SAME_LOOK_REASON,
  type NodeMapStyle,
} from '../../components/nodeMapStyle';
import { LeaveGuard } from './LeaveGuard';
import { OLD_TABS } from './oldTabs';
import { NodeMapStyleEditor } from './nodeMapStyle/NodeMapStyleEditor';
import { SettingsSection, type SectionIdentity } from './SettingsSection';

type Choice = 'site' | 'own';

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
 * Each person's own node map style. The draft is local and applies on Save only: the rule can
 * block a save, and the maps would redraw at every pick otherwise.
 */
export function NodeMapStyleSection(identity: SectionIdentity) {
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

  // Save and Discard remove the footer that has the focus: it goes to the checked radio.
  const radios = useRef<HTMLDivElement>(null);
  const [settled, setSettled] = useState(0);
  useEffect(() => {
    if (settled > 0) radios.current?.querySelector<HTMLInputElement>('input:checked')?.focus();
  }, [settled]);

  const discard = () => {
    setDraft(saved);
    if (personal === null) setChoice('site');
    setSettled((n) => n + 1);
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

  const siteDescription = `${PRESETS[site.preset].label}${editedCount(site) > 0 ? ', edited by the admin' : ''}. Follows the admin's changes.`;

  return (
    <SettingsSection
      {...identity}
      description="How the maps, their legends, the partition bars and the host badges draw each state"
    >
      <div ref={radios}>
        <RadioGroup
          legend="Node map style"
          value={choice}
          onChange={pick}
          options={[
            { value: 'site', label: 'Site style', description: siteDescription },
            {
              value: 'own',
              label: 'My own style',
              description: 'For you only, in this browser now, with your account later.',
            },
          ]}
        />
      </div>
      {choice === 'own' && (
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (!dirty || blocked) return;
            setPreference('nodeMapStyle', draft);
            setSettled((n) => n + 1);
          }}
        >
          <NodeMapStyleEditor idPrefix="mine" value={draft} onChange={setDraft} />
          {dirty && (
            <FormFooter
              sticky
              align="between"
              onCancel={discard}
              submitDisabled={blocked}
              submitDescribedBy={blocked ? 'own-style-save-reason' : undefined}
              labels={{ cancel: 'Discard', submit: 'Save' }}
              extra={
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <UnsavedIndicator visible />
                  {blocked && (
                    <span
                      id="own-style-save-reason"
                      className="basis-full text-sm text-(--color-text-secondary) sm:basis-auto"
                    >
                      {SAME_LOOK_REASON}
                    </span>
                  )}
                </div>
              }
            />
          )}
        </form>
      )}
      <LeaveGuard dirty={dirty} tabs={OLD_TABS} within={['preferences']} onDiscard={discard} />
      <ConfirmationModal
        open={askBack}
        title="Drop your own style?"
        message="The maps go back to the site style."
        hideSave
        labels={{ stay: 'Keep my style', discard: 'Use the site style' }}
        onClose={() => setAskBack(false)}
        onDiscard={() => {
          if (personal !== null) setPreference('nodeMapStyle', null);
          setDraft(site);
          setChoice('site');
          setAskBack(false);
        }}
      />
    </SettingsSection>
  );
}
