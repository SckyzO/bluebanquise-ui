import type { ReactNode } from 'react';

// Five cards, by width. One column, then two with the odd one spanning both. From xl (1 280 px) a
// grid of six: three cards of two columns, then two of three, so no cell stays empty. From the kpi width (1 560 px)
// one line of five. Four cards need no trick: two by two, then one line of four.
const FIVE =
  'sm:grid-cols-2 sm:[&>:last-child]:col-span-2 xl:grid-cols-6 xl:[&>*]:col-span-2 xl:[&>:nth-child(n+4)]:col-span-3 kpi:grid-cols-5 kpi:[&>*]:col-span-1 kpi:[&>:nth-child(n+4)]:col-span-1';
const FOUR = 'sm:grid-cols-2 xl:grid-cols-4';

/** The row of KPI cards of a page: four or five. */
export function KpiRow({ count, children }: { count: 4 | 5; children: ReactNode }) {
  return <div className={`grid grid-cols-1 gap-4 ${count === 5 ? FIVE : FOUR}`}>{children}</div>;
}
