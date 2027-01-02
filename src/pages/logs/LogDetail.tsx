import { LogEntryDetail, type LogLine } from '@sckyzo/cosmos-react';
import { useTimeZone } from '../../app/time';
import { AppDrawer, DrawerSlot } from '../../components/AppDrawer';

/**
 * One line in full, in a drawer. "Filter on this value" on a field (host, unit, level) filters
 * the page on it, which is how a host is clicked to filter.
 */
export function LogDetail({
  line,
  onClose,
  onFilter,
}: {
  line: LogLine | null;
  onClose: () => void;
  onFilter: (field: string, value: string) => void;
}) {
  const timeZone = useTimeZone();
  return (
    <DrawerSlot of={line}>
      {(shown) => (
        <AppDrawer
          title="Log line"
          description={[shown.fields?.unit, shown.source].filter(Boolean).join(' on ')}
          subject={shown.id}
          onClose={onClose}
        >
          <LogEntryDetail
            line={shown}
            timeZone={timeZone}
            showZone
            onFilterValue={(field, value) => {
              onFilter(field, String(value));
              onClose();
            }}
          />
        </AppDrawer>
      )}
    </DrawerSlot>
  );
}
