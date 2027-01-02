import { Button, FormRow } from '@sckyzo/cosmos-react';
import { useRef, useState } from 'react';
import { ACTION_ICONS } from '../../components/actionIcons';
import { DrawerSlot } from '../../components/AppDrawer';
import { WIDGET_INFO, type WidgetForms } from '../../components/widgetLines';
import { useConfig } from '../../config';
import type { WidgetChoices } from '../overview/overviewChoices';
import { WidgetsPanel } from '../overview/WidgetsDrawer';
import type { SettingsFields } from './fields';
import { formField, OVERVIEW_MAP, WIDGETS, widgetsFromDraft, widgetValues } from './useConfigDraft';

/** What the Overview starts with. The drawer of "Add widget" edits it, over the draft of the page. */
export function MapAndWidgets({ fields: { draft, pick, onDrawer } }: { fields: SettingsFields }) {
  const applied = widgetValues(useConfig().overview);
  const [isOpen, setOpen] = useState(false);
  const opens = useRef<HTMLButtonElement>(null);
  const held = widgetsFromDraft(draft);
  const choices: WidgetChoices = {
    ...held,
    set: ({ map, widgets, forms = {} }) => {
      if (map !== undefined) pick(OVERVIEW_MAP, String(map));
      if (widgets !== undefined) pick(WIDGETS, JSON.stringify(widgets));
      for (const [id, form] of Object.entries(forms)) {
        pick(formField(id as keyof WidgetForms), form);
      }
    },
    ofWidgets: {
      isKept: Object.entries(applied).some(([field, text]) => draft[field] !== text),
      forget: () => {
        for (const [field, text] of Object.entries(applied)) pick(field, text);
      },
    },
  };
  const titles = held.widgets.flat().map((id) => WIDGET_INFO[id].title);
  const there = held.map ? ['The map', ...titles] : titles;
  return (
    <>
      <FormRow
        label="Map and widgets"
        description={there.join(', ') || 'Neither the map nor a widget'}
      >
        {({ descriptionId }) => (
          <Button
            ref={opens}
            variant="secondary"
            icon={ACTION_ICONS.widgets}
            aria-label="Choose the map and the widgets"
            aria-describedby={descriptionId}
            aria-haspopup="dialog"
            aria-expanded={isOpen}
            onClick={() => setOpen((was) => !was)}
          >
            Choose…
          </Button>
        )}
      </FormRow>
      <DrawerSlot of={isOpen || null}>
        {() => (
          <WidgetsPanel
            choices={choices}
            description="For everyone, once you save."
            reset="Back to the saved widgets"
            onTitle={onDrawer}
            onClose={() => setOpen(false)}
            returnFocus={opens}
          />
        )}
      </DrawerSlot>
    </>
  );
}
