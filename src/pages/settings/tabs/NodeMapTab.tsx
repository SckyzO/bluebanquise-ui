import type { Ref } from 'react';
import { usePreferences } from '../../../app/preferencesContext';
import type { NodeMapStyle } from '../../../components/nodeMapStyle';
import type { SettingsFields } from '../fields';
import { NodeMapStyleEditor } from '../nodeMapStyle/NodeMapStyleEditor';
import { SettingsSection } from '../SettingsSection';
import { draftFromStyle } from '../useConfigDraft';

/** The site's node map style: how every map draws each state, for everyone. */
export function NodeMapTab({
  fields,
  style,
  headingRef,
}: {
  fields: SettingsFields;
  style: NodeMapStyle;
  headingRef: Ref<HTMLHeadingElement>;
}) {
  const { draft, pick } = fields;
  const ownStyle = usePreferences().preferences.nodeMapStyle !== null;
  return (
    <SettingsSection
      id="node-map-style"
      title="Node map style"
      help="node-map"
      description="How the maps, their legends, the partition bars and the host badges draw each state, for everyone. Each person can pick their own in Profile."
      headingRef={headingRef}
    >
      {ownStyle && (
        <p className="text-sm text-(--color-text-secondary)">
          You use your own style (Profile, Node map), so your maps do not show the site style.
        </p>
      )}
      <NodeMapStyleEditor
        idPrefix="config-style"
        value={style}
        onChange={(next) => {
          const changed = draftFromStyle(next);
          for (const field of Object.keys(changed)) {
            if (changed[field] !== draft[field]) pick(field, changed[field]);
          }
        }}
      />
    </SettingsSection>
  );
}
