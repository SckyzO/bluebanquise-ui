import { usePaired, useWindow } from '../../../components/table/widths';
import { arrange, WIDGET_INFO, type WidgetId } from '../../../components/widgetLines';
import { WIDGETS } from './registry';
import { useWidgetSite } from './useWidgetSite';

/**
 * A line of widgets: whole on a large screen, then two places a row, then one widget a row. It is
 * one grid at every width, so that a window that changes mounts no card again.
 */
export function WidgetLine({ ids }: { ids: readonly WidgetId[] }) {
  const site = useWidgetSite();
  const { split } = useWindow();
  const paired = usePaired();
  const shown = ids.filter((id) => WIDGETS[id].isOffered(site));
  if (shown.length === 0) return null;
  const { columns, isAlone } = arrange(
    shown.map((id) => WIDGET_INFO[id].places),
    split ? 4 : paired ? 2 : 1
  );
  return (
    <div
      className="grid gap-x-6 gap-y-5"
      style={{ gridTemplateColumns: columns.map((share) => `minmax(0,${share}fr)`).join(' ') }}
    >
      {shown.map((id, i) => {
        const { Body } = WIDGETS[id];
        return (
          <div key={id} className={isAlone[i] ? 'col-span-full' : undefined}>
            <Body isBeside={!isAlone[i]} />
          </div>
        );
      })}
    </div>
  );
}
