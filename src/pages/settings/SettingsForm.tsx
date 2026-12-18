import { Tabs } from '@sckyzo/cosmos-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { SOURCES, type SourceKey } from '../../app/sources';
import { TextField, type SettingsFields } from './fields';
import { DataTab } from './tabs/DataTab';
import { GeneralTab } from './tabs/GeneralTab';
import { NodeMapTab } from './tabs/NodeMapTab';
import { OperationsTab } from './tabs/OperationsTab';
import { PagesTab } from './tabs/PagesTab';
import { sourceField, type useConfigDraft } from './useConfigDraft';
import { inputId, type useSaveSession } from './useSaveSession';

// Inputs that are not typed into: Enter on one of them is not a Save.
const NOT_TEXT = new Set(['checkbox', 'radio', 'button', 'submit']);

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
    pick: (field, value, focusField) => {
      edited(focusField ?? null);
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
  // A number field commits what it shows only on blur, clamped: Enter leaves it first, then comes
  // back, and the Save waits for the next render, which reads the committed draft.
  const [saveRequests, setSaveRequests] = useState(0);
  const savesDone = useRef(0);
  useEffect(() => {
    if (savesDone.current === saveRequests) return;
    savesDone.current = saveRequests;
    onSave();
  }, [saveRequests, onSave]);

  const onKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    // 229: the Enter that confirms an input method, as Safari sends it with `isComposing` false.
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)
      return;
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || NOT_TEXT.has(input.type)) return;
    event.preventDefault();
    if (input.type === 'number') {
      flushSync(() => input.blur());
      // The field may have been drawn again on blur: the focus goes back to it by its id.
      document.getElementById(input.id)?.focus();
    }
    setSaveRequests((n) => n + 1);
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
        <OperationsTab fields={fields} headingRef={firstHeading} />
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
