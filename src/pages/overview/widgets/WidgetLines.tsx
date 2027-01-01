import { usePaired, useWindow } from '../../../components/table/widths';
import {
  arrange,
  shownLines,
  WIDGET_INFO,
  type WidgetLines as Lines,
} from '../../../components/widgetLines';
import { placeOf, WIDGETS } from './registry';
import { useWidgetSite } from './useWidgetSite';

/**
 * The lines of widgets: whole on a large screen, then two places a row, then one widget a row. All
 * of them are in one box that wraps: a widget that goes to another line, or a window that changes,
 * mounts no card again, which would ask its questions and draw its charts once more.
 */
export function WidgetLines({ lines }: { lines: Lines }) {
  const site = useWidgetSite();
  const { split } = useWindow();
  const paired = usePaired();
  const shown = shownLines(lines, (id) => WIDGETS[id].isOffered(site));
  if (shown.length === 0) return null;
  const cells = shown.flatMap((ids) => {
    const places = ids.map((id) => WIDGET_INFO[id].places);
    return arrange(places, split ? 4 : paired ? 2 : 1).map((cell, i) => ({ id: ids[i]!, ...cell }));
  });
  return (
    <div className="flex flex-wrap gap-x-6 gap-y-5">
      {cells.map(({ id, share, of, inRow }) => {
        const { Body } = WIDGETS[id];
        // Its share of what the gaps leave. One pixel less, which it then grows by: a sum rounded up
        // would put the last one of the row on the next.
        const width = `calc((100% - ${(inRow - 1) * 1.5}rem) * ${share / of} - 1px)`;
        return (
          <div
            key={id}
            id={placeOf(id)}
            className="min-w-0 scroll-my-5"
            style={{ flex: `1 0 ${width}` }}
          >
            <Body isBeside={inRow > 1} />
          </div>
        );
      })}
    </div>
  );
}
