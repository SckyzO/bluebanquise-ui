import { Badge, Button, FormRow, Modal } from '@sckyzo/cosmos-react';
import { RotateCcw } from 'lucide-react';
import { useState, type Ref } from 'react';
import { useDirector } from '../../../app/directorContext';
import { SOURCES, type SourceKey } from '../../../app/sources';
import { DEFAULT_KPI_EXPRESSIONS } from '../../../config';
import { ConfigFileCard } from '../ConfigFileCard';
import type { SettingsFields } from '../fields';
import { TILES } from '../labels';
import { SettingsSection } from '../SettingsSection';
import { kpiField, sourceField } from '../useConfigDraft';

const PHASE_2 = (
  <Badge intent="info" size="sm">
    Phase 2
  </Badge>
);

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
  /**
   * The last Test result of each source, null for one that did not answer. The page clears it once
   * the field is edited.
   */
  latencies: Partial<Record<SourceKey, number | null>>;
  onTested: (key: SourceKey, latencyMs: number | null) => void;
}) {
  const director = useDirector();
  const { draft, errors, text } = fields;
  const [askBack, setAskBack] = useState(false);
  return (
    <>
      <SettingsSection
        id="tile-expressions"
        title="Tile expressions"
        description="Simulated: the demo draws its own data and answers the default expressions only. A deployment sets these in its config.json template (see the documentation, Configure)."
        badge={PHASE_2}
        headingRef={headingRef}
      >
        {TILES.map(({ key, label }) => {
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
                          const { latencyMs } = director.testSource(draft[field].trim());
                          const isDown = key === 'prometheus' && director.getState().prometheusDown;
                          onTested(key, isDown ? null : latencyMs);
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
                    {latencies[key] === null
                      ? 'Prometheus does not answer, simulated'
                      : latencies[key] !== undefined && `${latencies[key]} ms, simulated`}
                  </p>
                )}
              </div>
            </FormRow>
          );
        })}
      </SettingsSection>
      <ConfigFileCard
        description="The file a real deployment reads"
        holds="The values saved here, in the shape of the deployed file"
        dirty={dirty}
      />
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
