import { Button, FormRow } from '@sckyzo/cosmos-react';
import { ACTION_ICONS } from '../../components/actionIcons';
import { configFile } from '../../app/configOverrides';
import { useConfig } from '../../config';
import { SettingsSection } from './SettingsSection';

function download(content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'config.json';
  link.click();
  // The browser starts the download after the click returns: revoke once it has.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** The configuration in use, as a config.json to download. */
export function ConfigFileCard({
  description,
  holds,
  dirty = false,
}: {
  description?: string;
  /** What the file holds, under the name of the row. */
  holds: string;
  /** A draft is open: the download waits for its Save. */
  dirty?: boolean;
}) {
  const config = useConfig();
  return (
    <SettingsSection
      id="config-file"
      title="config.json"
      help="config-file"
      description={description}
    >
      <FormRow label="Download config.json" description={holds}>
        <div className="flex flex-col items-start gap-1 sm:items-end">
          {/* The file holds what is saved: with a draft open, it would not be what is on screen. */}
          <Button
            icon={ACTION_ICONS.download}
            variant="secondary"
            disabled={dirty}
            aria-describedby={dirty ? 'download-reason' : undefined}
            onClick={() => download(configFile(config))}
          >
            Download config.json
          </Button>
          {dirty && (
            <p id="download-reason" className="text-xs text-(--color-text-secondary)">
              Save first: the file holds the saved configuration
            </p>
          )}
        </div>
      </FormRow>
    </SettingsSection>
  );
}
