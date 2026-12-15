import { ConfirmationModal, FormFooter, RadioGroup, UnsavedIndicator } from '@sckyzo/cosmos-react';
import { useState } from 'react';
import { usePreferences } from '../../app/preferencesContext';
import { useNodeMapStyle } from '../../app/useNodeMapStyle';
import { blocksSave, editedCount, PRESETS, type NodeMapStyle } from '../../components/nodeMapStyle';
import { LeaveGuard } from './LeaveGuard';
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
  const discard = () => {
    setDraft(saved);
    if (personal === null) setChoice('site');
  };
  const blocked = blocksSave(draft);

  const pick = (next: string) => {
    if (next === 'own') {
      setDraft(personal ?? site);
      setChoice('own');
    } else if (personal !== null) {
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
      {choice === 'own' && (
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (dirty && !blocked) setPreference('nodeMapStyle', draft);
          }}
        >
          <NodeMapStyleEditor idPrefix="mine" value={draft} onChange={setDraft} />
          {dirty && (
            <FormFooter
              sticky
              align="between"
              onCancel={discard}
              submitDisabled={blocked}
              labels={{ cancel: 'Discard', submit: 'Save' }}
              extra={<UnsavedIndicator visible />}
            />
          )}
        </form>
      )}
      <LeaveGuard dirty={dirty} tab="preferences" onDiscard={discard} />
      <ConfirmationModal
        open={askBack}
        title="Drop your own style?"
        message="The maps go back to the site style."
        hideSave
        labels={{ stay: 'Keep my style', discard: 'Use the site style' }}
        onClose={() => setAskBack(false)}
        onDiscard={() => {
          setPreference('nodeMapStyle', null);
          setChoice('site');
          setAskBack(false);
        }}
      />
    </SettingsSection>
  );
}
