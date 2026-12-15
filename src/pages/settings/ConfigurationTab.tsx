import {
  AlertBanner,
  Badge,
  Button,
  EmptyState,
  FormFooter,
  FormRow,
  Input,
  Modal,
  SegmentedControl,
  Textarea,
  UnsavedIndicator,
  toast,
} from '@sckyzo/cosmos-react';
import { Download, Lock, RotateCcw } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { configFile } from '../../app/configOverrides';
import { useDirector } from '../../app/directorContext';
import { useRole } from '../../app/role';
import { SOURCES, type SourceKey } from '../../app/sources';
import {
  DEFAULT_KPI_EXPRESSIONS,
  useConfig,
  type Config,
  type KpiKey,
  type PartitionsLayoutSetting,
} from '../../config';
import { LeaveGuard } from './LeaveGuard';
import { OperationsSection } from './OperationsSection';
import { SettingsLayout } from './SettingsLayout';
import { defineSections } from './sections';
import { SettingsSection } from './SettingsSection';
import {
  CARDS_MAX,
  CLUSTER_NAME,
  PARTITIONS_LAYOUT,
  kpiField,
  linkField,
  sourceField,
  useConfigDraft,
} from './useConfigDraft';

const SECTIONS = defineSections({
  cluster: 'Cluster',
  slurm: 'Slurm',
  operations: 'Operations',
  links: 'Links',
  'tile-expressions': 'Tile expressions',
  'data-sources': 'Data sources',
  'config-file': 'config.json',
});

const LINKS: { key: keyof Config['links']; label: string }[] = [
  { key: 'grafana', label: 'Grafana' },
  { key: 'explore', label: 'Explore' },
  { key: 'alertmanager', label: 'Alertmanager' },
  { key: 'prometheus', label: 'Prometheus' },
  { key: 'thanos', label: 'Thanos' },
];

const KPIS: { key: KpiKey; label: string }[] = [
  { key: 'cpuAllocated', label: 'CPU allocated' },
  { key: 'gpuAllocated', label: 'GPU allocated' },
  { key: 'clusterPower', label: 'Cluster power' },
];

const LAYOUTS: { value: PartitionsLayoutSetting; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'cards', label: 'Cards' },
  { value: 'table', label: 'Table' },
];

const CLUSTER_DESCRIPTION = 'Shown in the sidebar';
const CARDS_DESCRIPTION = 'With Auto, the most partitions shown as cards. More than that, a table.';

// The id of a field's input, for the focus to come back to.
const inputId = (field: string) => `config-${field}`;

function download(content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'config.json';
  link.click();
  // The browser starts the download after the click returns: revoke once it has.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function ConfigurationTab() {
  const { role } = useRole();
  // Above the role gate: a switch to operator and back keeps what was typed.
  const configDraft = useConfigDraft();
  if (role !== 'admin') {
    return (
      <EmptyState
        icon={Lock}
        intent="warning"
        title="Only an admin can change the configuration"
        description="Switch to the admin role in the user menu to change the cluster name, the Slurm layout, the links and the data sources, and to download config.json."
      />
    );
  }
  return <ConfigurationForm configDraft={configDraft} />;
}

function ConfigurationForm({ configDraft }: { configDraft: ReturnType<typeof useConfigDraft> }) {
  const config = useConfig();
  const director = useDirector();
  const { draft, set, errors, dirty, save, discard, backToDeployed } = configDraft;
  const [latencies, setLatencies] = useState<Partial<Record<SourceKey, number>>>({});
  const invalid = Object.keys(errors).length > 0;
  const [askBack, setAskBack] = useState(false);

  // Save and Discard remove the bar that has the focus. It goes to the field last edited, which is
  // still there, else to the first section.
  const lastEdited = useRef<string | null>(null);
  const firstHeading = useRef<HTMLHeadingElement>(null);
  const edit = (field: string, value: string) => {
    lastEdited.current = field;
    // A result is the answer for the value it was asked of.
    const source = SOURCES.find(({ key }) => sourceField(key) === field);
    if (source) setLatencies((current) => ({ ...current, [source.key]: undefined }));
    set(field, value);
  };
  const settleFocus = () => {
    const field =
      lastEdited.current === null ? null : document.getElementById(inputId(lastEdited.current));
    (field ?? firstHeading.current)?.focus();
  };

  // Enter in a field saves, as the Save button does.
  const submit = () => {
    if (!save()) return;
    settleFocus();
    toast.success('Configuration saved');
  };

  // One text row: the field's label is the input's name, as FormRow asks of a control it does not
  // know. FormRow describes only its own Cosmos controls, so the description is repeated, hidden,
  // for the input to point at.
  const rowId = useId();
  const text = (
    field: string,
    label: string,
    description?: string,
    width = 'w-full sm:w-80',
    expression = false
  ) => {
    const shared = {
      id: inputId(field),
      'aria-label': label,
      'aria-describedby': description === undefined ? undefined : `${rowId}-${field}`,
      value: draft[field],
      error: errors[field],
    };
    return (
      <div className={width}>
        {expression ? (
          // A PromQL expression is long and may span lines: a few rows, in monospace.
          <Textarea
            {...shared}
            className="font-mono"
            rows={2}
            autoResize
            maxRows={3}
            onChange={(e) => edit(field, e.target.value)}
          />
        ) : (
          <Input {...shared} onChange={(e) => edit(field, e.target.value)} />
        )}
        {description !== undefined && (
          <span id={`${rowId}-${field}`} hidden>
            {description}
          </span>
        )}
      </div>
    );
  };

  return (
    <SettingsLayout sections={SECTIONS.list}>
      {/* The sticky footer covers the last rows: whatever takes the focus, or is scrolled to, keeps
          room below it (WCAG 2.2, 2.4.11). */}
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        className="flex flex-col gap-6 [&_:is(input,button,a,select,[tabindex])]:scroll-mb-24"
      >
        <AlertBanner intent="warning">
          Demo. Changes are saved in this browser only. A real deployment reads{' '}
          <code>config.json</code>, so download it when you are done.
        </AlertBanner>
        <SettingsSection {...SECTIONS.of('cluster')} headingRef={firstHeading}>
          <FormRow label="Cluster name" description={CLUSTER_DESCRIPTION}>
            {text(CLUSTER_NAME, 'Cluster name', CLUSTER_DESCRIPTION)}
          </FormRow>
        </SettingsSection>
        <SettingsSection
          {...SECTIONS.of('slurm')}
          description="How the partitions of the Slurm page are laid out"
        >
          <FormRow label="Partitions layout">
            <SegmentedControl
              options={LAYOUTS}
              value={draft[PARTITIONS_LAYOUT] as PartitionsLayoutSetting}
              onChange={(layout) => {
                lastEdited.current = null;
                set(PARTITIONS_LAYOUT, layout);
              }}
            />
          </FormRow>
          <FormRow label="Cards limit" description={CARDS_DESCRIPTION}>
            {text(CARDS_MAX, 'Cards limit', CARDS_DESCRIPTION)}
          </FormRow>
        </SettingsSection>
        <SettingsSection
          {...SECTIONS.of('operations')}
          description="The thresholds of the Operations page. A deployment sets them in its config.json template (see the README)."
        >
          <OperationsSection text={text} />
        </SettingsSection>
        <SettingsSection
          {...SECTIONS.of('links')}
          description="Where the tool links of the sidebar and the pages lead"
        >
          {LINKS.map(({ key, label }) => (
            <FormRow key={key} label={label}>
              {text(linkField(key), label)}
            </FormRow>
          ))}
        </SettingsSection>
        <SettingsSection
          {...SECTIONS.of('tile-expressions')}
          description="Simulated: the demo draws its own data and answers the default expressions only. A deployment sets these in its config.json template (see the README)."
          badge={
            <Badge intent="info" size="sm">
              Phase 2
            </Badge>
          }
        >
          {KPIS.map(({ key, label }) => {
            const description = `The default is ${DEFAULT_KPI_EXPRESSIONS[key]}`;
            return (
              <FormRow key={key} label={label} description={description}>
                {text(kpiField(key), label, description, 'w-full sm:w-96', true)}
              </FormRow>
            );
          })}
        </SettingsSection>
        <SettingsSection
          {...SECTIONS.of('data-sources')}
          description="Simulated: this is what phase 2 will configure. Nothing reads these values yet. The sources stay when you go back to the deployed config."
          badge={
            <Badge intent="info" size="sm">
              Phase 2
            </Badge>
          }
        >
          {SOURCES.map(({ key, label }) => {
            const field = sourceField(key);
            return (
              <FormRow key={key} label={label}>
                {/* The width of the other rows: the field and Test on a line, the result under them. */}
                <div className="w-full sm:w-80" data-source={key}>
                  <div className="flex items-start gap-2">
                    {text(field, label, undefined, 'min-w-0 flex-1')}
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
                            setLatencies((current) => ({ ...current, [key]: latencyMs }));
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
          {...SECTIONS.of('config-file')}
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
          <FormRow
            label="Back to the deployed config"
            description="Clears every change saved in this browser. The data sources stay."
          >
            <Button icon={RotateCcw} variant="secondary" onClick={() => setAskBack(true)}>
              Back to the deployed config
            </Button>
          </FormRow>
        </SettingsSection>
        {dirty && (
          // The frame is Cosmos's `FormFooter`; its own submit button cannot carry the link to the
          // reason, so the two buttons are passed as children.
          <FormFooter
            align="between"
            bordered={false}
            className="sticky bottom-4 z-10 flex-wrap rounded-lg border border-(--color-border) bg-(--color-bg-elevated) px-4 pt-3! pb-3 shadow-lg"
            extra={
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <UnsavedIndicator visible />
                {invalid && (
                  <span
                    id="save-reason"
                    className="basis-full text-sm text-(--color-text-secondary) sm:basis-auto"
                  >
                    Fix the fields in red to save
                  </span>
                )}
              </div>
            }
          >
            <Button
              variant="secondary"
              onClick={() => {
                settleFocus();
                discard();
              }}
            >
              Discard
            </Button>
            <Button
              type="submit"
              disabled={invalid}
              aria-describedby={invalid ? 'save-reason' : undefined}
            >
              Save
            </Button>
          </FormFooter>
        )}
      </form>
      <LeaveGuard dirty={dirty} onDiscard={discard} />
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
    </SettingsLayout>
  );
}
