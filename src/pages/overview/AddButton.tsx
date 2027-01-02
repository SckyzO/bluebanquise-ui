import { Button, ButtonGroup, Menu } from '@sckyzo/cosmos-react';
import { ChevronDown, LayoutGrid, Plus } from 'lucide-react';

/**
 * "Add", after the others, and its arrow, which says on which line. Cosmos has no such button yet.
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
  const add = (
    <Button
      data-action={action}
      variant="secondary"
      size="sm"
      icon={Plus}
      aria-label={`Add ${title}`}
      onClick={onAdd}
    >
      Add
    </Button>
  );
  if (last === undefined) return add;
  return (
    <ButtonGroup className="shrink-0">
      {add}
      <Menu align="end">
        <Menu.Trigger
          variant="secondary"
          size="sm"
          icon={ChevronDown}
          chevron={false}
          className="px-1.5!"
          aria-label={`Where to add ${title}`}
        />
        <Menu.Content width="w-64">
          {last !== null && (
            <Menu.Item
              icon={Plus}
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
        </Menu.Content>
      </Menu>
    </ButtonGroup>
  );
}
