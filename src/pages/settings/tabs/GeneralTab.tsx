import { FormRow } from '@sckyzo/cosmos-react';
import type { Ref } from 'react';
import type { Config } from '../../../config';
import type { SettingsFields } from '../fields';
import { SettingsSection } from '../SettingsSection';
import { CLUSTER_NAME, linkField } from '../useConfigDraft';

const LINKS: { key: keyof Config['links']; label: string }[] = [
  { key: 'grafana', label: 'Grafana' },
  { key: 'explore', label: 'Explore' },
  { key: 'alertmanager', label: 'Alertmanager' },
  { key: 'prometheus', label: 'Prometheus' },
  { key: 'thanos', label: 'Thanos' },
];

/** The cluster's name, and the services the UI links to. */
export function GeneralTab({
  fields,
  headingRef,
}: {
  fields: SettingsFields;
  headingRef: Ref<HTMLHeadingElement>;
}) {
  const { text } = fields;
  return (
    <>
      <SettingsSection id="cluster" title="Cluster" headingRef={headingRef}>
        <FormRow label="Cluster name" description="Shown in the sidebar">
          {text(CLUSTER_NAME)}
        </FormRow>
      </SettingsSection>
      <SettingsSection
        id="links"
        title="Services"
        description="The tools the UI links to, alerts and queries included"
      >
        {LINKS.map(({ key, label }) => (
          <FormRow key={key} label={label}>
            {text(linkField(key))}
          </FormRow>
        ))}
      </SettingsSection>
    </>
  );
}
