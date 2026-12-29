import { Link } from '@sckyzo/cosmos-react';
import { useMemo } from 'react';
import { useRole } from '../../app/role';
import { selectSnapshot, useSnapshot } from '../../data/source';
import { handoverOf, type HandoverCount } from '../operations/handover';
import { HandoverLine } from '../operations/HandoverBand';
import { useNowData } from './nowData';

/** The band's counts that the line shows, as the mockup has them: no maintenances started. */
const LINE_COUNTS: readonly HandoverCount['key'][] = ['issues', 'returned', 'notes'];

/** The news since the reader's last visit, in one line: the band of Operations, and a link to it. */
export function VisitLine() {
  const { canRead } = useRole();
  const snapshot = useSnapshot(selectSnapshot);
  const { items, board, waiting } = useNowData();
  const handover = useMemo(() => handoverOf(items, board, snapshot), [items, board, snapshot]);
  return (
    <HandoverLine
      handover={handover}
      canRead={canRead}
      missing={waiting.detected ?? null}
      only={LINE_COUNTS}
    >
      <Link href="/operations">
        Operations <span aria-hidden="true">→</span>
      </Link>
    </HandoverLine>
  );
}
