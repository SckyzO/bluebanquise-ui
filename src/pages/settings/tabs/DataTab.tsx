import { Badge, Button, FormRow, Modal } from '@sckyzo/cosmos-react';
import { Download, RotateCcw } from 'lucide-react';
import { useState, type Ref } from 'react';
import { configFile } from '../../../app/configOverrides';
import { useDirector } from '../../../app/directorContext';
import { SOURCES, type SourceKey } from '../../../app/sources';
import { DEFAULT_KPI_EXPRESSIONS, useConfig, type KpiKey } from '../../../config';
import type { SettingsFields } from '../fields';
import { SettingsSection } from '../SettingsSection';
import { kpiField, sourceField } from '../useConfigDraft';

const KPIS: { key: KpiKey; label: string }[] = [
  { key: 'cpuAllocated', label: 'CPU allocated' },
  { key: 'gpuAllocated', label: 'GPU allocated' },
  { key: 'clusterPower', label: 'Cluster power' },
];

const PHASE_2 = (
  <Badge intent="info" size="sm">
    Phase 2
  </Badge>
);

function download(content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'config.json';
  link.click();
  // The browser starts the download after the click returns: revoke once it has.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/**
 * Where the data comes from, and the deployment: the tile expressions, the data sources, the
 * config.json download and the way back to the deployed config.
 */
export function DataTab({
  fields,
  headingRef,
  dirty,
  backToDeployed,
  latencies,
  onTested,
}: {
  fields: SettingsFields;
  headingRef: Ref<HTMLHeadingElement>;
  dirty: boolean;
  backToDeployed: () => void;
  /** The last Test result of each source, cleared by the page once its field is edited. */
  latencies: Partial<Record<SourceKey, number>>;
  onTested: (key: SourceKey, latencyMs: number) => void;
}) {
  const config = useConfig();
  const director = useDirector();
  const { draft, errors, text } = fields;
  const [askBack, setAskBack] = useState(false);
  return (
    <>
      <SettingsSection
        id="tile-expressions"
        title="Tile expressions"
        description="Simulated: the demo draws its own data and answers the default expressions only. A deployment sets these in its config.json template (see the README)."
        badge={PHASE_2}
        headingRef={headingRef}
      >
        {KPIS.map(({ key, label }) => {
          const description = `The default is ${DEFAULT_KPI_EXPRESSIONS[key]}`;
          return (
            <FormRow key={key} label={label} description={description}>
              {text(kpiField(key), 'w-full sm:w-96', true)}
            </FormRow>
          );
        })}
      </SettingsSection>
      <SettingsSection
        id="data-sources"
        title="Data sources"
        description="Simulated: this is what phase 2 will configure. Nothing reads these values yet. The sources stay when you go back to the deployed config."
        badge={PHASE_2}
      >
        {SOURCES.map(({ key, label }) => {
          const field = sourceField(key);
          return (
            <FormRow key={key} label={label}>
              {/* The width of the other rows: the field and Test on a line, the result under them. */}
              <div className="w-full sm:w-80" data-source={key}>
                <div className="flex items-start gap-2">
                  {text(field, 'min-w-0 flex-1')}
                  {director !== null && (
                    <div className="h-ctrl-36 flex items-center">
                      <Button
                        variant="secondary"
                        size="sm"
                        aria-label={`Test ${label}`}
                        disabled={errors[field] !== undefined}
                        onClick={() => {
                          // The value in the field, saved or not: an admin checks a URL before saving it.
                          onTested(key, director.testSource(draft[field].trim()).latencyMs);
                        }}
                      >
                        Test
                      </Button>
                    </div>
                  )}
                </div>
                {director !== null && (
                  // The line is kept when empty, so that a result shifts nothing.
                  <p className="mt-1 min-h-5 text-sm text-(--color-text-secondary)" role="status">
                    {latencies[key] !== undefined && `${latencies[key]} ms, simulated`}
                  </p>
                )}
              </div>
            </FormRow>
          );
        })}
      </SettingsSection>
      <SettingsSection
        id="config-file"
        title="config.json"
        description="The file a real deployment reads"
      >
        <FormRow
          label="Download config.json"
          description="The values saved here, in the shape of the deployed file"
        >
          <div className="flex flex-col items-start gap-1 sm:items-end">
            {/* The file holds what is saved: with a draft open, it would not be what is on screen. */}
            <Button
              icon={Download}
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
      <SettingsSection
        id="reset"
        title="Reset"
        description="For the site configuration saved in this browser"
      >
        <FormRow
          label="Back to the deployed config"
          description="Clears every change saved in this browser. The data sources stay."
        >
          <Button icon={RotateCcw} variant="secondary" onClick={() => setAskBack(true)}>
            Back to the deployed config
          </Button>
        </FormRow>
      </SettingsSection>
      <Modal.Alert
        open={askBack}
        intent="danger"
        title="Back to the deployed config?"
        message={
          dirty
            ? 'This clears every change saved in this browser, and the changes not saved yet. The data sources stay.'
            : 'This clears every change saved in this browser. The data sources stay.'
        }
        cancelLabel="Cancel"
        labels={{ confirm: 'Back to the deployed config' }}
        onClose={() => setAskBack(false)}
        onConfirm={() => {
          backToDeployed();
          setAskBack(false);
        }}
      />
    </>
  );
}
