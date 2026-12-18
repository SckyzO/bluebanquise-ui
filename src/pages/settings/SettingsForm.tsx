import { Tabs } from '@sckyzo/cosmos-react';
import { useState, type KeyboardEvent } from 'react';
import { SOURCES, type SourceKey } from '../../app/sources';
import { TextField, type SettingsFields } from './fields';
import { OperationsSection } from './OperationsSection';
import { SettingsSection } from './SettingsSection';
import { DataTab } from './tabs/DataTab';
import { GeneralTab } from './tabs/GeneralTab';
import { NodeMapTab } from './tabs/NodeMapTab';
import { PagesTab } from './tabs/PagesTab';
import { sourceField, type useConfigDraft } from './useConfigDraft';
import { inputId, type useSaveSession } from './useSaveSession';

/**
 * The panels of the Settings tabs, in one form over the page's one draft: Enter in a field saves,
 * as Save in the header does. Only the open panel is drawn.
 */
export function SettingsForm({
  configDraft,
  session,
}: {
  configDraft: ReturnType<typeof useConfigDraft>;
  session: ReturnType<typeof useSaveSession>;
}) {
  const { draft, style, set, errors, dirty } = configDraft;
  const { form, firstHeading, onSave, edited, backToDeployed } = session;
  const [latencies, setLatencies] = useState<Partial<Record<SourceKey, number>>>({});

  const edit = (field: string, value: string) => {
    edited(field);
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
      edited(null);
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

  // Save is a plain button: Enter in a one-line field saves, while a text area keeps its new line.
  const onKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    if (!(event.target instanceof HTMLInputElement)) return;
    event.preventDefault();
    onSave();
  };

  return (
    <form ref={form} className="flex flex-col gap-6" onKeyDown={onKeyDown}>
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
    </form>
  );
}
