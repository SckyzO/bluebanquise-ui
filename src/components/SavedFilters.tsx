import { Button, Input, Menu, Modal } from '@sckyzo/cosmos-react';
import { Bookmark, ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { usePreferences } from '../app/preferencesContext';
import { useTimeRange } from '../app/timeRangeContext';
import {
  addFilter,
  defaultFilterName,
  filterUrl,
  NAME_MAX,
  type FilterPage,
} from '../app/savedFilters';
import { pageSearch } from '../pages/filterSearch';
import { MENU_TRIGGER } from './menuTrigger';

// What each page keeps in a saved filter: its own parameters, as pageSearch writes them.
const KEEPS: Record<FilterPage, string> = {
  alerts: 'the severities, the state, the label filters and the search',
  hosts: 'the states and the search',
  logs: 'the filters and the time range',
};

const ERRORS = {
  duplicate: 'This name is already used',
  full: 'You have 50 saved filters on this page: delete one first',
};

function SaveDialog({
  page,
  search,
  onClose,
}: {
  page: FilterPage;
  search: string;
  onClose: () => void;
}) {
  const { preferences, setPreference } = usePreferences();
  const [name, setName] = useState(() => defaultFilterName(page, search));
  // Cosmos 0.12's Modal moves the focus to its first control, over `autoFocus`: this effect runs
  // after that and puts it on the name.
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);
  // Checked as the name is typed, so that the refusal shows before Save is pressed.
  const attempt = addFilter(preferences.savedFilters, { page, name, search }, 0);
  const error = 'error' in attempt ? ERRORS[attempt.error] : undefined;
  const save = () => {
    if (error !== undefined || name.trim() === '') return;
    setPreference('savedFilters', (current) => {
      const next = addFilter(current, { page, name, search }, Date.now());
      return 'list' in next ? next.list : current;
    });
    onClose();
  };
  return (
    <Modal open onClose={onClose} size="md">
      <Modal.Header
        title="Save filter"
        description={`Keeps ${KEEPS[page]} now set on this page, to open again from the Saved menu.`}
        onClose={onClose}
      />
      <Modal.Body>
        <Input
          label="Name"
          value={name}
          maxLength={NAME_MAX}
          error={error}
          ref={field}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            // Enter while an input method is composing picks a candidate: it is not a save.
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
            e.preventDefault();
            save();
          }}
        />
      </Modal.Body>
      <Modal.Footer>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={error !== undefined || name.trim() === ''} onClick={save}>
          Save
        </Button>
      </Modal.Footer>
    </Modal>
  );
}

/**
 * The saved filters of one page: Save filter keeps the filters now set (the page's own parameters
 * in the URL), and the Saved menu opens one of the page's filters again.
 */
export function SavedFilters({ page }: { page: FilterPage }) {
  const { preferences } = usePreferences();
  const [params] = useSearchParams();
  const { range } = useTimeRange();
  const [saving, setSaving] = useState(false);
  // The dialog's own trap would restore the focus to the name field, which closing removes: the
  // focus goes back to the button that opened it.
  const saveButton = useRef<HTMLButtonElement>(null);
  const wasSaving = useRef(false);
  useEffect(() => {
    if (wasSaving.current && !saving) saveButton.current?.focus();
    wasSaving.current = saving;
  }, [saving]);
  const saved = preferences.savedFilters.filter((f) => f.page === page);
  return (
    <div className="flex items-center gap-2">
      <Menu>
        <Menu.Trigger className={MENU_TRIGGER}>
          <Bookmark className="size-4" aria-hidden />
          Saved
          <ChevronDown className="size-4" aria-hidden />
        </Menu.Trigger>
        <Menu.Content aria-label="Saved filters" width="w-64">
          {saved.length === 0 ? (
            <Menu.Item disabled>Nothing saved yet</Menu.Item>
          ) : (
            saved.map((f) => (
              <Menu.Item key={f.id} href={filterUrl(f)}>
                {f.name}
              </Menu.Item>
            ))
          )}
        </Menu.Content>
      </Menu>
      <Button ref={saveButton} variant="secondary" onClick={() => setSaving(true)}>
        Save filter
      </Button>
      {saving && (
        <SaveDialog
          page={page}
          search={pageSearch(page, params, range)}
          onClose={() => setSaving(false)}
        />
      )}
    </div>
  );
}
