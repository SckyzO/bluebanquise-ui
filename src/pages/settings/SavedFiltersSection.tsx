import { Badge, Button, EmptyState } from '@sckyzo/cosmos-react';
import { Bookmark } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { operatorOnly } from '../../app/pages';
import { usePreferences } from '../../app/preferencesContext';
import { useRole } from '../../app/role';
import {
  FILTER_PAGE_LABELS,
  FILTER_PATHS,
  filterUrl,
  removeFilter,
  type FilterPage,
} from '../../app/savedFilters';
import { SettingsSection, type SectionIdentity } from './SettingsSection';

/**
 * Every saved filter of Alerts, Hosts and Logs, with Open and Delete. A filter of a page the role
 * cannot open stays in the list, so that it can still be deleted; its Open is disabled.
 */
export function SavedFiltersSection(identity: SectionIdentity) {
  const { preferences, setPreference } = usePreferences();
  const { canAct } = useRole();
  const navigate = useNavigate();
  const { savedFilters } = preferences;
  const locked = (page: FilterPage) => !canAct && operatorOnly(FILTER_PATHS[page]);
  // Deleting a row takes away the button that has the focus: it goes to the next row, else the
  // previous one, else the text that says nothing is saved.
  const list = useRef<HTMLUListElement>(null);
  const empty = useRef<HTMLDivElement>(null);
  const emptied = useRef(false);
  useEffect(() => {
    if (emptied.current && savedFilters.length === 0) empty.current?.focus();
    emptied.current = false;
  }, [savedFilters]);
  const remove = (id: string, at: number) => {
    const rows = list.current?.children;
    const neighbour = rows?.[at + 1] ?? rows?.[at - 1];
    if (neighbour === undefined) emptied.current = true;
    // A disabled Open cannot take the focus: the row's Delete then does.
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
            <li key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <Badge size="sm">{FILTER_PAGE_LABELS[f.page]}</Badge>
              <span className="min-w-0 flex-1 truncate font-medium">{f.name}</span>
              {locked(f.page) && (
                <span className="text-xs text-(--color-text-secondary)">
                  Needs the operator level
                </span>
              )}
              <Button
                variant="secondary"
                size="sm"
                aria-label={`Open ${f.name}`}
                disabled={locked(f.page)}
                onClick={() => void navigate(filterUrl(f))}
              >
                Open
              </Button>
              <Button
                variant="secondary"
                size="sm"
                intent="danger"
                aria-label={`Delete ${f.name}`}
                onClick={() => remove(f.id, at)}
              >
                Delete
              </Button>
            </li>
          ))}
        </ul>
      )}
    </SettingsSection>
  );
}
