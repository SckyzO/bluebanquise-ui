import { Button, FormRow, Modal } from '@sckyzo/cosmos-react';
import { useState, type Ref } from 'react';
import { ACTION_ICONS } from '../../../components/actionIcons';
import { DEFAULT_KPI_EXPRESSIONS, type KpiKey } from '../../../config';
import { ConfigFileCard } from '../ConfigFileCard';
import type { SettingsFields } from '../fields';
import { METRICS, TILES } from '../labels';
import { SettingsSection } from '../SettingsSection';
import { kpiField } from '../useConfigDraft';

const LOAD = 'The CPU and GPU tile, Load and power, Slurm';
const JOBS = 'The first row, with the Mixed look';

/** Where each one shows. */
const WHERE: Record<KpiKey, string> = {
  cpuAllocated: LOAD,
  gpuAllocated: LOAD,
  clusterPower: 'Load and power',
  jobsRunning: JOBS,
  jobsPending: JOBS,
};

/**
 * Where the data comes from, and the deployment: the metrics, the config.json download
 * and the way back to the deployed config.
 */
export function DataTab({
  fields,
  headingRef,
  dirty,
  backToDeployed,
}: {
  fields: SettingsFields;
  headingRef: Ref<HTMLHeadingElement>;
  dirty: boolean;
  backToDeployed: () => void;
}) {
  const { draft, text } = fields;
  const [askBack, setAskBack] = useState(false);
  return (
    <>
      <SettingsSection
        id="tile-expressions"
        title={METRICS}
        help="tile-expressions"
        description="What BBUI asks Prometheus. The demo answers the default expressions only."
        headingRef={headingRef}
      >
        {TILES.map(({ key, label }) => {
          const standard = DEFAULT_KPI_EXPRESSIONS[key];
          const description =
            draft[kpiField(key)] === standard ? WHERE[key] : `The default is ${standard}`;
          return (
            <FormRow key={key} label={label} description={description}>
              {text(kpiField(key), 'w-full sm:w-112', true)}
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
          description="Clears every change saved in this browser"
        >
          <Button icon={ACTION_ICONS.reset} variant="secondary" onClick={() => setAskBack(true)}>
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
            ? 'This clears every change saved in this browser, and the changes not saved yet.'
            : 'This clears every change saved in this browser.'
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
