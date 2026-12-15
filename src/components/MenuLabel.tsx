/**
 * The name of a menu item, in the weight and color of the mockup's menus. Cosmos writes an item's
 * name in the item's regular gray (docs/cosmos-ports.md). A danger item keeps its red.
 */
export function MenuLabel({ children, danger = false }: { children: string; danger?: boolean }) {
  return (
    <span className={danger ? 'font-medium' : 'font-medium text-(--color-text-primary)'}>
      {children}
    </span>
  );
}
