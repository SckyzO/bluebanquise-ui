import { Button, Menu, SplitButton } from '@sckyzo/cosmos-react';
import { LayoutGrid } from 'lucide-react';
import { ACTION_ICONS } from '../../components/actionIcons';

/**
 * "Add", after the others, and its arrow, which says on which line.
 */
export function AddButton({
  title,
  action,
  last,
  onAdd,
  onNewLine,
}: {
  title: string;
  action: string;
  /**
   * The last line: its number, its last widget, and whether there is room for this one. Null on a
   * page without one. Left out where a line is nothing to see: there is no arrow.
   */
  last?: { number: number; widget: string; hasRoom: boolean } | null;
  onAdd: () => void;
  onNewLine: () => void;
}) {
  const add = {
    'data-action': action,
    variant: 'secondary',
    size: 'sm',
    'aria-label': `Add ${title}`,
    onClick: onAdd,
  } as const;
  if (last === undefined)
    return (
      <Button {...add} icon={ACTION_ICONS.add}>
        Add
      </Button>
    );
  return (
    <SplitButton
      {...add}
      icon={ACTION_ICONS.add}
      className="shrink-0"
      menuLabel={`Where to add ${title}`}
      menuWidth="w-64"
      menu={
        <>
          {last !== null && (
            <Menu.Item
              icon={ACTION_ICONS.add}
              disabled={!last.hasRoom}
              description={
                last.hasRoom ? `After ${last.widget}` : `Line ${last.number} has no room left`
              }
              onSelect={onAdd}
            >
              {`At the end of line ${last.number}`}
            </Menu.Item>
          )}
          <Menu.Item
            icon={LayoutGrid}
            description={`Line ${(last?.number ?? 1) + 1}, at the bottom of the page`}
            onSelect={onNewLine}
          >
            On a new line
          </Menu.Item>
        </>
      }
    >
      Add
    </SplitButton>
  );
}
