import { ConfirmationModal, FormFooter, RadioGroup, UnsavedIndicator } from '@sckyzo/cosmos-react';
import { useEffect, useRef, useState } from 'react';
import { useNodeMapStyle } from '../../app/useNodeMapStyle';
import type { Layer } from '../../components/mapLayers';
import { editedCount, PRESETS, SAME_LOOK_REASON } from '../../components/nodeMapStyle';
import type { OwnStyleDraft } from './useOwnStyleDraft';
import { LayerControl } from '../settings/nodeMapStyle/LayerControl';
import { NodeMapStyleEditor } from '../settings/nodeMapStyle/NodeMapStyleEditor';
import { NodeMapStylePreview } from '../settings/nodeMapStyle/NodeMapStylePreview';
import { SettingsSection, type SectionIdentity } from '../settings/SettingsSection';

/**
 * Each person's own node map style, edited beside its preview, or the site's, with its preview alone:
 * only the site changes that one. The draft comes from the page, which keeps it across tabs.
 */
export function NodeMapStyleSection({
  own,
  ...identity
}: SectionIdentity & { own: OwnStyleDraft }) {
  const { site } = useNodeMapStyle();
  const { choice, draft, dirty, blocked } = own;
  const [siteLayer, setSiteLayer] = useState<Layer>('slurm');

  // Save and Discard remove the footer that has the focus: it goes to the checked radio.
  const radios = useRef<HTMLDivElement>(null);
  const [settled, setSettled] = useState(0);
  useEffect(() => {
    if (settled > 0) radios.current?.querySelector<HTMLInputElement>('input:checked')?.focus();
  }, [settled]);

  const discard = () => {
    own.discard();
    setSettled((n) => n + 1);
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
          onChange={own.pick}
          options={[
            { value: 'site', label: 'Site style', description: siteDescription },
            {
              value: 'own',
              label: 'My own style',
              description: 'For you only, in this browser now, with your account later',
            },
          ]}
        />
      </div>
      {choice === 'site' && (
        <div className="flex flex-col gap-6">
          <LayerControl id="site-layer" value={siteLayer} onChange={setSiteLayer} />
          <NodeMapStylePreview style={site} layer={siteLayer} />
        </div>
      )}
      {choice === 'own' && (
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (own.save()) setSettled((n) => n + 1);
          }}
        >
          <NodeMapStyleEditor idPrefix="mine" value={draft} onChange={own.setDraft} />
          {dirty && (
            <FormFooter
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
      <ConfirmationModal
        open={own.askBack}
        title="Drop your own style?"
        message="The maps go back to the site style."
        hideSave
        labels={{ stay: 'Keep my style', discard: 'Use the site style' }}
        onClose={own.cancelBack}
        onDiscard={own.confirmBack}
      />
    </SettingsSection>
  );
}
