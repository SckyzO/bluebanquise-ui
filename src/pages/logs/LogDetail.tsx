import { Drawer, LogEntryDetail, type LogLine } from '@sckyzo/cosmos-react';
import { useTimeZone } from '../../app/time';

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
    <Drawer open={line !== null} onClose={onClose} ariaLabel="Log line">
      <Drawer.Header
        title="Log line"
        description={timeZone === 'UTC' ? 'Time in UTC' : undefined}
        onClose={onClose}
      />
      <Drawer.Body>
        {line !== null && (
          <LogEntryDetail
            line={line}
            timeZone={timeZone}
            onFilterValue={(field, value) => {
              onFilter(field, String(value));
              onClose();
            }}
          />
        )}
      </Drawer.Body>
    </Drawer>
  );
}
