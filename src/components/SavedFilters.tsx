import { Button, Input, Menu, Modal } from '@sckyzo/cosmos-react';
import { Bookmark } from 'lucide-react';
import { useMemo, useRef, useState, type RefObject } from 'react';
import { useSearchParams } from 'react-router';
import { usePreferences } from '../app/preferencesContext';
import { useRole } from '../app/role';
import { onRulesTab } from '../app/rulesTab';
import { useTimeRange } from '../app/timeRangeContext';
import {
  addFilter,
  defaultFilterName,
  filterUrl,
  NAME_MAX,
  type FilterPage,
} from '../app/savedFilters';
import { withParams } from '../app/withParams';
import type { Snapshot } from '../data/model';
import { useSnapshot } from '../data/source';
import { pageSearch } from '../pages/filterSearch';

const selectHosts = (s: Snapshot) => s.hosts;

// What each page keeps in a saved filter: its own parameters, as pageSearch writes them.
const KEEPS: Record<FilterPage, string> = {
  alerts: 'the severities, the state, the label filters and the search',
  hosts: 'the states, the group, the node set and the search',
  logs: 'the filters and the time range',
};
// The Rules tab of Alerts has its own.
const RULES_KEEPS = 'the chip and the search of the rules';
// A viewer may not read the groups: the Hosts page ignores their `?group=`.
const VIEWER_HOSTS_KEEPS = 'the states, the node set and the search';

const ERRORS = {
  duplicate: 'This name is already used',
  full: 'You have 50 saved filters on this page: delete one first',
};

function SaveDialog({
  page,
  keeps,
  search,
  returnFocus,
  onClose,
}: {
  page: FilterPage;
  /** What `search` holds, in words. */
  keeps: string;
  search: string;
  /** What takes the focus back on close: Save filter, which a click does not focus in Safari. */
  returnFocus: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}) {
  const { preferences, setPreference } = usePreferences();
  const [name, setName] = useState(() => defaultFilterName(page, search));
  const field = useRef<HTMLInputElement>(null);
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
    <Modal open onClose={onClose} size="md" initialFocus={field} returnFocus={returnFocus}>
      <Modal.Header
        title="Save filter"
        description={`Keeps ${keeps} now set on this page, to open again from the Saved menu.`}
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
  const saveButton = useRef<HTMLButtonElement>(null);
  const hosts = useSnapshot(selectHosts);
  const known = useMemo(() => new Set(hosts.map((h) => h.name)), [hosts]);
  const { canRead } = useRole();
  const noGroup = page === 'hosts' && !canRead;
  const applied = noGroup ? withParams(params, ['group'], new URLSearchParams()) : params;
  const onRules = page === 'alerts' && onRulesTab(params);
  const saved = preferences.savedFilters.filter((f) => f.page === page);
  return (
    <div className="flex items-center gap-2">
      <Menu>
        <Menu.Trigger variant="secondary" icon={Bookmark}>
          Saved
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
          keeps={noGroup ? VIEWER_HOSTS_KEEPS : onRules ? RULES_KEEPS : KEEPS[page]}
          search={pageSearch(page, applied, range, known)}
          returnFocus={saveButton}
          onClose={() => setSaving(false)}
        />
      )}
    </div>
  );
}
