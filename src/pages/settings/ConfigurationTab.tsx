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
import { useRef, useState } from 'react';
import { configFile } from '../../app/configOverrides';
import { useDirector } from '../../app/directorContext';
import { usePreferences } from '../../app/preferencesContext';
import { useRole } from '../../app/role';
import { SOURCES, type SourceKey } from '../../app/sources';
import {
  DEFAULT_KPI_EXPRESSIONS,
  useConfig,
  type Config,
  type KpiKey,
  type PartitionsLayoutSetting,
} from '../../config';
import type { VerdictColor } from '../../data/verdict';
import { SAME_LOOK_REASON } from '../../components/nodeMapStyle';
import { LeaveGuard } from './LeaveGuard';
import { OperationsSection } from './OperationsSection';
import { NodeMapStyleEditor } from './nodeMapStyle/NodeMapStyleEditor';
import { SettingsLayout } from './SettingsLayout';
import { defineSections } from './sections';
import { SettingsSection } from './SettingsSection';
import {
  CARDS_MAX,
  CLUSTER_NAME,
  PARTITIONS_LAYOUT,
  VERDICT_COLOR,
  kpiField,
  draftFromStyle,
  isStyleField,
  linkField,
  sourceField,
  useConfigDraft,
} from './useConfigDraft';

const SECTIONS = defineSections({
  cluster: 'Cluster',
  slurm: 'Slurm',
  'host-page': 'Host page',
  'node-map-style': 'Node map style',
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

const VERDICT_COLORS: { value: VerdictColor; label: string }[] = [
  { value: 'risk', label: 'By risk' },
  { value: 'amber', label: 'Always amber' },
  { value: 'worst', label: 'Worst system' },
];

const VERDICT_COLOR_DESCRIPTION =
  'By risk: red while the node still takes jobs, or a critical alert fires and nobody is on it; amber otherwise.';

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
  // Above the role gate, so the draft belongs to the page and not to the form that the gate
  // unmounts. A switch away from admin with a draft asks first (LeaveGuard); Discard drops it.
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
  const { draft, style, set, errors, dirty, save, discard, backToDeployed } = configDraft;
  const [latencies, setLatencies] = useState<Partial<Record<SourceKey, number>>>({});
  const invalid = Object.keys(errors).length > 0;
  // A style error has no text field to be red: the footer names it.
  const styleOnly = invalid && Object.keys(errors).every(isStyleField);
  const ownStyle = usePreferences().preferences.nodeMapStyle !== null;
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

  // One text field. Its row names it and describes it, whatever the row's own description says.
  const text = (field: string, width = 'w-full sm:w-80', expression = false) => {
    const shared = { id: inputId(field), value: draft[field], error: errors[field] };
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
      </div>
    );
  };

  return (
    <SettingsLayout sections={SECTIONS.list}>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        className="flex flex-col gap-6"
      >
        <AlertBanner intent="warning">
          Demo. Changes are saved in this browser only. A real deployment reads{' '}
          <code>config.json</code>, so download it when you are done.
        </AlertBanner>
        <SettingsSection {...SECTIONS.of('cluster')} headingRef={firstHeading}>
          <FormRow label="Cluster name" description={CLUSTER_DESCRIPTION}>
            {text(CLUSTER_NAME)}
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
            {text(CARDS_MAX)}
          </FormRow>
        </SettingsSection>
        <SettingsSection
          {...SECTIONS.of('host-page')}
          description="How the host page says whether a host is in production"
        >
          <FormRow label="Verdict colour out of production">
            <SegmentedControl
              options={VERDICT_COLORS}
              value={draft[VERDICT_COLOR] as VerdictColor}
              onChange={(color) => {
                lastEdited.current = null;
                set(VERDICT_COLOR, color);
              }}
            />
            <p className="mt-2 max-w-prose text-sm text-(--color-text-secondary)">
              {VERDICT_COLOR_DESCRIPTION}
            </p>
          </FormRow>
        </SettingsSection>
        <SettingsSection
          {...SECTIONS.of('node-map-style')}
          description="How the maps, their legends, the partition bars and the host badges draw each state, for everyone. Each person can pick their own in Preferences."
        >
          {ownStyle && (
            <p className="text-sm text-(--color-text-secondary)">
              You use your own style (Settings, Preferences), so your maps do not show the site
              style.
            </p>
          )}
          <NodeMapStyleEditor
            idPrefix="config-style"
            value={style}
            onChange={(next) => {
              lastEdited.current = null;
              const fields = draftFromStyle(next);
              for (const field of Object.keys(fields)) {
                if (fields[field] !== draft[field]) set(field, fields[field]);
              }
            }}
          />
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
              {text(linkField(key))}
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
                {text(kpiField(key), 'w-full sm:w-96', true)}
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
          // Sticky, it keeps room for what takes the focus under it (WCAG 2.2, 2.4.11).
          <FormFooter
            sticky
            align="between"
            onCancel={() => {
              settleFocus();
              discard();
            }}
            submitDisabled={invalid}
            submitDescribedBy={invalid ? 'save-reason' : undefined}
            labels={{ cancel: 'Discard', submit: 'Save' }}
            extra={
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <UnsavedIndicator visible />
                {invalid && (
                  <span
                    id="save-reason"
                    className="basis-full text-sm text-(--color-text-secondary) sm:basis-auto"
                  >
                    {styleOnly ? SAME_LOOK_REASON : 'Fix the fields in red to save'}
                  </span>
                )}
              </div>
            }
          />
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
