import { Fragment } from 'react';
import { StateLook } from './TileBar';
import type { MarkGroup } from './mixed';
import { MARKS_GAP, markSize } from './tileRows';

/** A mark for each host, a space between two functions. A drawing: the tile says it in words. */
export function TileMarks({ groups, narrow }: { groups: readonly MarkGroup[]; narrow: boolean }) {
  const count = groups.reduce((sum, { marks }) => sum + marks.length, 0);
  // A space is less than a mark.
  const size = markSize(count + groups.length - 1, narrow);
  return (
    <span aria-hidden="true" data-marks className="flex flex-wrap" style={{ gap: MARKS_GAP }}>
      {groups.map(({ group, marks }, i) => (
        <Fragment key={group}>
          {i > 0 && <span style={{ width: size / 2 }} />}
          {marks.map(({ title, tone, shape }) => (
            <span key={title} title={title} className="grid" style={{ width: size, height: size }}>
              <StateLook tone={tone} shape={shape} />
            </span>
          ))}
        </Fragment>
      ))}
    </span>
  );
}
