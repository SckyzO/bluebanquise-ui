import {
  AlertBanner,
  Badge,
  Button,
  EmptyState,
  Input,
  SegmentedControl,
} from '@sckyzo/cosmos-react';
import { Download, Lock, RotateCcw } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { configFile } from '../../app/configOverrides';
import { useConfigOverrides } from '../../app/configOverridesContext';
import { useDirector } from '../../app/directorContext';
import { useRole } from '../../app/role';
import { SOURCES, loadSources, saveSources, type SourceKey } from '../../app/sources';
import { isHttpUrl, useConfig, type Config, type PartitionsLayoutSetting } from '../../config';
import { SettingsSection } from './SettingsSection';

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

const urlError = (text: string) => (isHttpUrl(text) ? null : 'Enter an http or https URL');
const nameError = (text: string) => (text.trim() === '' ? 'Enter a name' : null);
const maxError = (text: string) =>
  /^\d+$/.test(text) && Number(text) >= 1 && Number(text) <= 999
    ? null
    : 'Enter a whole number from 1 to 999';

// A value that passes `check` is applied at once, trimmed when `trim` says so. One that does not stays in the field as typed,
// with its error, and the applied value is untouched until the text is valid again.
function Field({
  label,
  applied,
  check,
  onApply,
  action,
  trim = false,
}: {
  label: string;
  applied: string;
  check: (text: string) => string | null;
  onApply: (text: string) => void;
  action?: ReactNode;
  trim?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const error = draft === null ? null : check(draft);
  return (
    <div className="flex items-end gap-2">
      <div className="min-w-0 flex-1">
        <Input
          label={label}
          value={draft ?? applied}
          error={error ?? undefined}
          onChange={(e) => {
            const typed = e.target.value;
            const text = trim ? typed.trim() : typed;
            if (check(text) === null) {
              setDraft(null);
              onApply(text);
            } else {
              setDraft(typed);
            }
          }}
        />
      </div>
      {action}
    </div>
  );
}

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
  return <ConfigurationForm />;
}

function ConfigurationForm() {
  const config = useConfig();
  const { overrides, setOverrides, clear } = useConfigOverrides();
  const director = useDirector();
  const [sources, setSources] = useState(loadSources);
  const [latencies, setLatencies] = useState<Partial<Record<SourceKey, number>>>({});
  // A new key remounts the fields, which drops the invalid text still typed in them.
  const [epoch, setEpoch] = useState(0);
  const layoutLabel = useId();

  return (
    <div className="flex flex-col gap-6">
      <AlertBanner intent="warning">
        Demo · Saved in this browser only. A real deployment reads <code>config.json</code>:
        download it when you are done.
      </AlertBanner>
      <div key={epoch} className="flex flex-col gap-6">
        <SettingsSection id="cluster" title="Cluster">
          <Field
            label="Cluster name"
            applied={config.clusterName}
            check={nameError}
            onApply={(clusterName) => setOverrides({ ...overrides, clusterName })}
          />
        </SettingsSection>
        <SettingsSection
          id="slurm"
          title="Slurm"
          description="How the partitions of the Slurm page are laid out"
        >
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <span id={layoutLabel} className="text-sm font-medium">
                Partitions layout
              </span>
              <SegmentedControl
                aria-labelledby={layoutLabel}
                options={LAYOUTS}
                value={config.slurm.partitionsLayout}
                onChange={(partitionsLayout) =>
                  setOverrides({
                    ...overrides,
                    slurm: { ...overrides.slurm, partitionsLayout },
                  })
                }
              />
            </div>
            <Field
              label="Cards limit"
              applied={String(config.slurm.partitionsCardsMax)}
              check={maxError}
              onApply={(text) =>
                setOverrides({
                  ...overrides,
                  slurm: { ...overrides.slurm, partitionsCardsMax: Number(text) },
                })
              }
            />
          </div>
        </SettingsSection>
        <SettingsSection
          id="links"
          title="Links"
          description="Where the tool links of the sidebar and the pages lead"
        >
          <div className="flex flex-col gap-4">
            {LINKS.map(({ key, label }) => (
              <Field
                key={key}
                label={label}
                applied={config.links[key]}
                check={urlError}
                trim
                onApply={(url) =>
                  setOverrides({ ...overrides, links: { ...overrides.links, [key]: url } })
                }
              />
            ))}
          </div>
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
          <div className="flex flex-col gap-4">
            {SOURCES.map(({ key, label }) => (
              <Field
                key={key}
                label={label}
                applied={sources[key]}
                check={urlError}
                trim
                onApply={(url) => {
                  const next = { ...sources, [key]: url };
                  setSources(next);
                  saveSources(next);
                }}
                action={
                  director !== null && (
                    <div className="h-ctrl-36 flex items-center gap-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        aria-label={`Test ${label}`}
                        onClick={() => {
                          const { latencyMs } = director.testSource(key);
                          setLatencies((current) => ({ ...current, [key]: latencyMs }));
                        }}
                      >
                        Test
                      </Button>
                      <span
                        className="text-sm whitespace-nowrap text-(--color-text-secondary)"
                        role="status"
                      >
                        {latencies[key] !== undefined && `${latencies[key]} ms · simulated`}
                      </span>
                    </div>
                  )
                }
              />
            ))}
          </div>
        </SettingsSection>
      </div>
      <div className="flex flex-wrap gap-3">
        <Button icon={Download} onClick={() => download(configFile(config))}>
          Download config.json
        </Button>
        <Button
          variant="secondary"
          icon={RotateCcw}
          onClick={() => {
            clear();
            setEpoch((n) => n + 1);
          }}
        >
          Back to the deployed config
        </Button>
      </div>
    </div>
  );
}
