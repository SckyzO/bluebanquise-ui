import { Badge, Button } from '@sckyzo/cosmos-react';
import { useNavigate } from 'react-router';
import { PAGES } from '../../app/pages';
import { usePreferences } from '../../app/preferencesContext';
import { useRole } from '../../app/role';
import { FILTER_PAGE_LABELS, FILTER_PATHS, filterUrl, removeFilter } from '../../app/savedFilters';
import { SettingsSection } from './SettingsSection';

const operatorOnly = (to: string) => PAGES.find((p) => p.to === to)?.operatorOnly === true;

/**
 * Every saved filter of Alerts, Hosts and Logs, with Open and Delete. A filter of a page the role
 * cannot open stays in the list, so that it can still be deleted; its Open is disabled.
 */
export function SavedFiltersSection() {
  const { preferences, setPreference } = usePreferences();
  const { canAct } = useRole();
  const navigate = useNavigate();
  const { savedFilters } = preferences;
  return (
    <SettingsSection
      title="Saved filters"
      hint="Saved from the Save filter button of Alerts, Hosts and Logs, and opened from their Saved menu or the command palette"
    >
      {savedFilters.length === 0 ? (
        <p className="text-sm text-(--color-text-secondary)">
          Nothing saved yet. Set filters on Alerts, Hosts or Logs, then use Save filter.
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-(--color-border-subtle)">
          {savedFilters.map((f) => (
            <li
              key={f.id}
              aria-label={f.name}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2"
            >
              <Badge size="sm">{FILTER_PAGE_LABELS[f.page]}</Badge>
              <span className="min-w-0 flex-1 truncate font-medium">{f.name}</span>
              <Button
                variant="secondary"
                size="sm"
                aria-label={`Open ${f.name}`}
                disabled={!canAct && operatorOnly(FILTER_PATHS[f.page])}
                onClick={() => void navigate(filterUrl(f))}
              >
                Open
              </Button>
              <Button
                variant="secondary"
                size="sm"
                intent="danger"
                aria-label={`Delete ${f.name}`}
                onClick={() =>
                  setPreference('savedFilters', (current) => removeFilter(current, f.id))
                }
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
