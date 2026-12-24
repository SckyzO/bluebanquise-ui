import { PageHeader } from '@sckyzo/cosmos-react';
import { alertmanagerUrl } from '../app/links';
import { ExternalLinkButton } from '../components/ExternalLinkButton';
import { SavedFilters } from '../components/SavedFilters';
import { useConfig } from '../config';
import { AlertsTab } from './alerts/AlertsTab';

export function Alerts() {
  const { links } = useConfig();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        as="h1"
        title="Alerts"
        description="Alertmanager, with the Prometheus rules and the BlueBanquise Supervision exporter"
        actions={
          <>
            <SavedFilters page="alerts" />
            <ExternalLinkButton label="Alertmanager" url={alertmanagerUrl(links)} />
          </>
        }
      />
      <AlertsTab />
    </div>
  );
}
