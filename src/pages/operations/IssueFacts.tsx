import { Button } from '@sckyzo/cosmos-react';
import { useMemo, type RefObject } from 'react';
import { ACTION_ICONS } from '../../components/actionIcons';
import { useRole } from '../../app/role';
import { useTimeZone } from '../../app/time';
import { menuItems, type MenuItem } from '../../components/actions/menuItems';
import type { Board } from '../../data/model';
import { selectSnapshot, useSnapshot, useSource } from '../../data/source';
import { factsOf } from './facts';
import type { Item } from './types';

/**
 * What the nodes of `item` have in common (`factsOf`), and Expire… on a silence for an operator:
 * the menu's dialog, on the item's nodes, which `onExpire` opens.
 */
export function IssueFacts({
  item,
  items,
  board,
  onExpire,
}: {
  item: Item;
  items: readonly Item[];
  board: Board;
  onExpire(expire: MenuItem, opener: RefObject<HTMLElement | null>): void;
}) {
  const { role, canRead, canSilence } = useRole();
  const { can } = useSource();
  const snapshot = useSnapshot(selectSnapshot);
  const timeZone = useTimeZone();
  // Per snapshot, not per render: the Slurm fact expands every running job.
  const { facts, expire } = useMemo(() => {
    const facts = factsOf(item, snapshot, items, board, canRead, timeZone);
    if (!canSilence || !facts.some((f) => f.kind === 'silence')) return { facts, expire: null };
    const held = new Set(item.hosts);
    const nodes = snapshot.hosts.filter((h) => held.has(h.name));
    const ctx = { role, can, sources: snapshot.sources, silences: snapshot.silences };
    const expire = menuItems(nodes, ctx).find((i) => i.key === 'expireSilence') ?? null;
    return { facts, expire: expire?.disabled === null ? expire : null };
  }, [item, snapshot, items, board, canRead, canSilence, can, timeZone, role]);
  if (facts.length === 0) return null;

  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">What they have in common</h3>
      <ul className="list-disc space-y-1 ps-5 text-sm">
        {facts.map((fact) => (
          <li key={`${fact.kind}:${fact.silence?.id ?? fact.text}`} className="wrap-anywhere">
            {fact.text}
            {fact.kind === 'silence' && expire !== null && (
              <>
                {' '}
                <Button
                  variant="link"
                  size="sm"
                  icon={ACTION_ICONS.expireSilence}
                  onClick={(e) => onExpire(expire, { current: e.currentTarget })}
                >
                  Expire…
                </Button>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
