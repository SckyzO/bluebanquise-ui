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
  UnsavedIndicator,
  toast,
} from '@sckyzo/cosmos-react';
import { Download, Lock, RotateCcw } from 'lucide-react';
import { useRef, useState } from 'react';
import { configFile } from '../../app/configOverrides';
import { useDirector } from '../../app/directorContext';
import { useRole } from '../../app/role';
import { SOURCES, type SourceKey } from '../../app/sources';
import { useConfig, type Config, type PartitionsLayoutSetting } from '../../config';
import { LeaveGuard } from './LeaveGuard';
import { SettingsLayout } from './SettingsLayout';
import { SettingsSection } from './SettingsSection';
import {
  CARDS_MAX,
  CLUSTER_NAME,
  PARTITIONS_LAYOUT,
  linkField,
  sourceField,
  useConfigDraft,
} from './useConfigDraft';

// The ids are the ones the sections give themselves.
const SECTIONS = [
  { id: 'cluster', label: 'Cluster' },
  { id: 'slurm', label: 'Slurm' },
  { id: 'links', label: 'Links' },
  { id: 'data-sources', label: 'Data sources' },
  { id: 'config-file', label: 'config.json' },
];

const LINKS: { key: keyof Config['links']; label: string }[] = [
  { key: 'grafana', label: 'Grafana' },
  { key: 'explore', label: 'Explore' },
  { key: 'alertmanager', label: 'Alertmanager' },
  { key: 'prometheus', label: 'Prometheus' },
  { key: 'thanos', label: 'Thanos' },
];

const LAYOUTS: { value: PartitionsLayoutSetting; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'cards', label: 'Cards' },
  { value: 'table', label: 'Table' },
];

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
        title="Configuration needs the admin level"
        description="Switch to the admin role from the user menu."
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
    set(field, value);
  };
  const settleFocus = () => {
    const field =
      lastEdited.current === null ? null : document.getElementById(inputId(lastEdited.current));
    (field ?? firstHeading.current)?.focus();
  };

  // One text row: the field's label is the input's name, as FormRow asks of a control it does not
  // know.
  // Enter in a field saves, as the Save button does.
  const submit = () => {
    if (!save()) return;
    settleFocus();
    toast.success('Configuration saved');
  };

  const text = (field: string, label: string, width = 'w-full sm:w-80') => (
    <div className={`${width}`}>
      <Input
        id={inputId(field)}
        aria-label={label}
        value={draft[field]}
        error={errors[field]}
        onChange={(e) => edit(field, e.target.value)}
      />
    </div>
  );

  return (
    <SettingsLayout sections={SECTIONS}>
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
        <SettingsSection id="cluster" title="Cluster" headingRef={firstHeading}>
          <FormRow label="Cluster name" description="Shown in the sidebar">
            {text(CLUSTER_NAME, 'Cluster name')}
          </FormRow>
        </SettingsSection>
        <SettingsSection
          id="slurm"
          title="Slurm"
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
          <FormRow
            label="Cards limit"
            description="With Auto, the most partitions shown as cards. More than that, a table"
          >
            {text(CARDS_MAX, 'Cards limit')}
          </FormRow>
        </SettingsSection>
        <SettingsSection
          id="links"
          title="Links"
          description="Where the tool links of the sidebar and the pages lead"
        >
          {LINKS.map(({ key, label }) => (
            <FormRow key={key} label={label}>
              {text(linkField(key), label)}
            </FormRow>
          ))}
        </SettingsSection>
        <SettingsSection
          id="data-sources"
          title="Data sources"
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
                    {text(field, label, 'min-w-0 flex-1')}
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
          id="config-file"
          title="config.json"
          description="The file a real deployment reads"
        >
          <FormRow
            label="Download config.json"
            description="The values saved here, in the shape of the deployed file"
          >
            <Button
              icon={Download}
              variant="secondary"
              onClick={() => download(configFile(config))}
            >
              Download config.json
            </Button>
          </FormRow>
          <FormRow
            label="Back to the deployed config"
            description="Clears every change saved in this browser. The data sources stay"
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
        intent="warning"
        title="Back to the deployed config?"
        message="This clears every change saved in this browser. The data sources stay."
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
