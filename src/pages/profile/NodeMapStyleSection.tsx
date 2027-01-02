import { ConfirmationModal, RadioGroup } from '@sckyzo/cosmos-react';
import { useState, type Ref } from 'react';
import { useNodeMapStyle } from '../../app/useNodeMapStyle';
import type { Layer } from '../../components/mapLayers';
import { editedCount, PRESETS } from '../../components/nodeMapStyle';
import type { OwnStyleDraft } from './useOwnStyleDraft';
import { LayerControl } from '../settings/nodeMapStyle/LayerControl';
import { NodeMapStyleEditor } from '../settings/nodeMapStyle/NodeMapStyleEditor';
import { NodeMapStylePreview } from '../settings/nodeMapStyle/NodeMapStylePreview';
import { SettingsSection, type SectionIdentity } from '../settings/SettingsSection';

/**
 * Each person's own node map style, edited beside its preview, or the site's, with its preview alone:
 * only the site changes that one. The draft comes from the page, which keeps it across tabs and has
 * its Save.
 */
export function NodeMapStyleSection({
  own,
  choices,
  ...identity
}: SectionIdentity & {
  own: OwnStyleDraft;
  /** The two choices: the focus goes to the checked one after Save and Discard. */
  choices: Ref<HTMLDivElement>;
}) {
  const { site } = useNodeMapStyle();
  const { choice, draft } = own;
  const [siteLayer, setSiteLayer] = useState<Layer>('slurm');

  const siteDescription = `${PRESETS[site.preset].label}${editedCount(site) > 0 ? ', edited by the admin' : ''}. Follows the admin's changes.`;

  return (
    <SettingsSection
      {...identity}
      description="How the maps, their legends, the partition bars and the host badges draw each state"
    >
      <div ref={choices}>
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
        <NodeMapStyleEditor idPrefix="mine" value={draft} onChange={own.setDraft} />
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
