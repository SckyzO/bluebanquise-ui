import { Badge, Button, EmptyState, Input } from '@sckyzo/cosmos-react';
import { Bookmark } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { ACTION_ICONS } from '../../components/actionIcons';
import { usePageAccess } from '../../app/pages';
import { usePreferences } from '../../app/preferencesContext';
import {
  FILTER_PAGE_LABELS,
  FILTER_PATHS,
  filterUrl,
  NAME_MAX,
  removeFilter,
  renameFilter,
  type FilterPage,
} from '../../app/savedFilters';
import { SettingsSection, type SectionIdentity } from '../settings/SettingsSection';

const RENAME_ERRORS = {
  empty: 'Enter a name',
  long: `Use at most ${NAME_MAX} characters`,
  duplicate: 'This name is already used',
};

/**
 * Every saved filter of Alerts, Hosts and Logs, with Open, Rename and Delete. A filter of a page the role
 * cannot open, or the site does not have, stays in the list, so that it can still be deleted; its
 * Open is disabled.
 */
export function SavedFiltersSection(identity: SectionIdentity) {
  const { preferences, setPreference } = usePreferences();
  const access = usePageAccess();
  const navigate = useNavigate();
  const { savedFilters } = preferences;
  // Why a filter of the page cannot be opened, or null.
  const closed = (page: FilterPage) =>
    ({ open: null, locked: 'Needs the operator level', absent: 'Not on this site' })[
      access(FILTER_PATHS[page])
    ];
  // Deleting a row takes away the button that has the focus: it goes to the next row, else the
  // previous one, else the text that says nothing is saved.
  const list = useRef<HTMLUListElement>(null);
  const empty = useRef<HTMLDivElement>(null);
  const emptied = useRef(false);
  useEffect(() => {
    if (emptied.current && savedFilters.length === 0) empty.current?.focus();
    emptied.current = false;
  }, [savedFilters]);
  // One row is edited at a time. Enter and Escape give the focus back to the row's Rename; a blur
  // leaves it where the user went.
  const [editing, setEditing] = useState<{ id: string; draft: string; error?: string } | null>(
    null
  );
  const refocus = useRef<string | null>(null);
  useEffect(() => {
    if (refocus.current === null) return;
    list.current?.querySelector<HTMLButtonElement>(`[data-rename="${refocus.current}"]`)?.focus();
    refocus.current = null;
  });
  const save = (focus: boolean) => {
    if (editing === null) return;
    const result = renameFilter(savedFilters, editing.id, editing.draft);
    if ('error' in result) {
      setEditing({ ...editing, error: RENAME_ERRORS[result.error] });
      return;
    }
    setPreference('savedFilters', (current) => {
      const next = renameFilter(current, editing.id, editing.draft);
      return 'list' in next ? next.list : current;
    });
    if (focus) refocus.current = editing.id;
    setEditing(null);
  };
  const cancel = () => {
    if (editing !== null) refocus.current = editing.id;
    setEditing(null);
  };
  const remove = (id: string, at: number) => {
    const rows = list.current?.children;
    const neighbour = rows?.[at + 1] ?? rows?.[at - 1];
    if (neighbour === undefined) emptied.current = true;
    // A disabled Open cannot take the focus: the row's Rename then does.
    else neighbour.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    setPreference('savedFilters', (current) => removeFilter(current, id));
  };
  return (
    <SettingsSection
      {...identity}
      description="Saved from the Save filter button of Alerts, Hosts and Logs, and opened from their Saved menu or the command palette"
    >
      {savedFilters.length === 0 ? (
        <div ref={empty} tabIndex={-1} role="group" aria-label="Nothing saved yet">
          <EmptyState
            compact
            icon={Bookmark}
            title="Nothing saved yet"
            description="Set filters on Alerts, Hosts or Logs, then use Save filter."
          />
        </div>
      ) : (
        <ul ref={list} className="flex flex-col divide-y divide-(--color-border)">
          {savedFilters.map((f, at) => (
            <li key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2">
              <Badge size="sm">{FILTER_PAGE_LABELS[f.page]}</Badge>
              {editing?.id === f.id ? (
                <Input
                  className="min-w-0 flex-1"
                  size="sm"
                  aria-label={`Name of ${f.name}`}
                  value={editing.draft}
                  maxLength={NAME_MAX}
                  error={editing.error}
                  autoFocus
                  onChange={(e) => setEditing({ id: f.id, draft: e.target.value })}
                  onBlur={() => {
                    // Switching windows blurs the field too: a half-typed name is not saved then.
                    if (document.hasFocus()) save(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      // The key press that follows would otherwise land on Rename, which the focus
                      // has just moved to, and open the field again.
                      e.preventDefault();
                      save(true);
                    } else if (e.key === 'Escape') cancel();
                  }}
                />
              ) : (
                <span className="min-w-0 flex-1 truncate font-medium">{f.name}</span>
              )}
              {closed(f.page) !== null && (
                <span className="text-xs text-(--color-text-secondary)">{closed(f.page)}</span>
              )}
              {/* On a phone, under the name: beside it, they would leave it a letter. */}
              <span className="flex gap-3 max-sm:w-full">
                <Button
                  variant="secondary"
                  size="sm"
                  aria-label={`Open ${f.name}`}
                  disabled={closed(f.page) !== null}
                  onClick={() => void navigate(filterUrl(f))}
                >
                  Open
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={ACTION_ICONS.rename}
                  data-rename={f.id}
                  aria-label={`Rename ${f.name}`}
                  onClick={() => setEditing({ id: f.id, draft: f.name })}
                >
                  Rename
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  intent="danger"
                  icon={ACTION_ICONS.remove}
                  aria-label={`Delete ${f.name}`}
                  onClick={() => remove(f.id, at)}
                >
                  Delete
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </SettingsSection>
  );
}
