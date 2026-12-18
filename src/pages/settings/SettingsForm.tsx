import { FormFooter, Tabs, UnsavedIndicator, toast } from '@sckyzo/cosmos-react';
import { useRef, useState } from 'react';
import { SOURCES, type SourceKey } from '../../app/sources';
import { SAME_LOOK_REASON } from '../../components/nodeMapStyle';
import { TextField, type SettingsFields } from './fields';
import { OperationsSection } from './OperationsSection';
import { SettingsSection } from './SettingsSection';
import { DataTab } from './tabs/DataTab';
import { GeneralTab } from './tabs/GeneralTab';
import { NodeMapTab } from './tabs/NodeMapTab';
import { PagesTab } from './tabs/PagesTab';
import { isStyleField, sourceField, type useConfigDraft } from './useConfigDraft';

// The id of a field's input, for the focus to come back to.
const inputId = (field: string) => `config-${field}`;

/**
 * The panels of the Settings tabs, in one form over the page's one draft: Enter in any field saves,
 * and the footer saves or discards the edits of every tab. Only the open panel is drawn.
 */
export function SettingsForm({ configDraft }: { configDraft: ReturnType<typeof useConfigDraft> }) {
  const { draft, style, set, errors, dirty, save, discard, backToDeployed } = configDraft;
  const [latencies, setLatencies] = useState<Partial<Record<SourceKey, number>>>({});
  const invalid = Object.keys(errors).length > 0;
  // A style error has no text field to be red: the footer names it.
  const styleOnly = invalid && Object.keys(errors).every(isStyleField);

  // Save and Discard remove the bar that has the focus. It goes to the field last edited, when the
  // open tab still shows it, else to the first card of the open tab.
  const lastEdited = useRef<string | null>(null);
  const firstHeading = useRef<HTMLHeadingElement>(null);
  const edit = (field: string, value: string) => {
    lastEdited.current = field;
    // A result is the answer for the value it was asked of.
    const source = SOURCES.find(({ key }) => sourceField(key) === field);
    if (source) setLatencies((current) => ({ ...current, [source.key]: undefined }));
    set(field, value);
  };
  const fields: SettingsFields = {
    draft,
    errors,
    edit,
    pick: (field, value) => {
      lastEdited.current = null;
      set(field, value);
    },
    text: (field, width, expression) => (
      <TextField
        id={inputId(field)}
        value={draft[field]}
        error={errors[field]}
        onChange={(value) => edit(field, value)}
        width={width}
        expression={expression}
      />
    ),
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

  return (
    <form
      noValidate
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Tabs.Panel value="general" className="flex flex-col gap-6">
        <GeneralTab fields={fields} headingRef={firstHeading} />
      </Tabs.Panel>
      <Tabs.Panel value="pages" className="flex flex-col gap-6">
        <PagesTab fields={fields} headingRef={firstHeading} />
      </Tabs.Panel>
      <Tabs.Panel value="node-map" className="flex flex-col gap-6">
        <NodeMapTab fields={fields} style={style} headingRef={firstHeading} />
      </Tabs.Panel>
      <Tabs.Panel value="operations" className="flex flex-col gap-6">
        <SettingsSection
          id="operations"
          title="Operations"
          description="The thresholds of the Operations page. A deployment sets them in its config.json template (see the README)."
          headingRef={firstHeading}
        >
          <OperationsSection text={fields.text} />
        </SettingsSection>
      </Tabs.Panel>
      <Tabs.Panel value="data" className="flex flex-col gap-6">
        <DataTab
          fields={fields}
          headingRef={firstHeading}
          dirty={dirty}
          backToDeployed={backToDeployed}
          latencies={latencies}
          onTested={(key, latencyMs) =>
            setLatencies((current) => ({ ...current, [key]: latencyMs }))
          }
        />
      </Tabs.Panel>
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
  );
}
