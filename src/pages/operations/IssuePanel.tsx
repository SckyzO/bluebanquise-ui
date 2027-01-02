// The issue panel: opened from a row of Now (`?issue=<node>`), on the whole item that
// holds the node, else on the return to production of the window that holds it. Its header
// and its claim, the host page's controls on the checked nodes, the nodes, what they have in
// common, the thread, and Show these hosts. A drawer with no backdrop: the table stays in reach
// beside it. A viewer reads states and names only: the public titles, the nodes as text,
// no thread, and every action disabled. An action the source cannot do is absent.
import { Drawer, EmptyState, Link } from '@sckyzo/cosmos-react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { focusHeading, focusIfLost, focusIsLost } from '../../app/focus';
import { useRole } from '../../app/role';
import { formatWhen, useTimeZone } from '../../app/time';
import { breakable } from '../../components/breakable';
import { OperatorButton } from '../../components/OperatorButton';
import { RefreshError } from '../../components/RefreshError';
import { backToOpener } from '../../components/actions/backToOpener';
import type { MenuItem } from '../../components/actions/menuItems';
import {
  NodeActionDialogs,
  type NodeActionRequest,
} from '../../components/actions/NodeActionDialogs';
import { NodeMenus } from '../../components/actions/NodeMenus';
import type { SendKey, SentAction } from '../../components/actions/useBatches';
import { useWindow } from '../../components/table/widths';
import { useStoreQueue } from '../../components/useStoreWrite';
import { formatDuration } from '../../data/age';
import type { Board, Snapshot } from '../../data/model';
import { countedNames, fold } from '../../data/nodeset';
import { noDataText, SLURMRESTD, waitingForStore } from '../../data/noData';
import { hasSlurm } from '../../data/packs';
import { readRefreshError } from '../../data/refreshError';
import { alertOf } from '../../data/signals';
import { selectSnapshot, useSnapshot, useSource } from '../../data/source';
import { claimKey, focusMoved, othersOn, useClaim } from './claim';
import { whoIsOn } from './facts';
import { IssueFacts } from './IssueFacts';
import { IssueNodes } from './IssueNodes';
import { itemOfHost } from './issues';
import { ChipBadge } from './itemCells';
import { missingTitle } from './missing';
import { oldDetails } from './oldDetails';
import { nodeCount } from './planned';
import { rowHolding } from './rowFocus';
import { BACK_TITLE, holderNames } from './rows';
import { boundOf, whoOf } from './stages';
import { TakeOverDialog } from './TakeOverDialog';
import { Thread } from './Thread';
import type { BackRow, Item } from './types';
import type { NowData } from './useOperations';

// Muting an alert for the team, or ending a silence, is not taking the problem: they claim nothing.
// Nor does Add note, whose dialog sends no action.
const CLAIMS_NOTHING: ReadonlySet<SendKey> = new Set<SendKey>(['silence', 'expireSilence']);

const NONE_CHECKED: ReadonlySet<string> = new Set();

// The panel's widths, past the largest size of a drawer: with the causes under the names, and with a
// column for them. The screen caps them: at 390 px the panel takes the whole width. The end-to-end
// tests measure them.
const PANEL_WIDTH = 'w-[45rem]';
const PANEL_WIDTH_WITH_CAUSES = 'w-[64rem]';

/**
 * "4 nodes, since 11:08 (12 min), nobody on it", "started by alice" for a maintenance nobody
 * holds; with someone on it, "mlefevre is on 3 of 4 nodes since 09:10", from the first claim. A
 * start that is the snapshot's time is no age to say. Before the store has answered, or on a
 * maintenance whose detail is not read, the line does not say that nobody is.
 */
function itemLine(
  item: Item,
  board: Board,
  { now, reads }: Snapshot,
  timeZone: string | undefined
): string {
  const { holders } = whoOf(item, item.hosts, board, waitingForStore(reads) !== null);
  const total = item.hosts.length;
  if (holders.length === 0) {
    const since = item.startIsFallback
      ? []
      : [`since ${formatWhen(item.start, now, timeZone)} (${formatDuration(now - item.start)})`];
    const who = whoIsOn(item, board, reads);
    return [nodeCount(total), ...since, ...(who === null ? [] : [who])].join(', ');
  }
  const held = holders.flatMap((h) => h.hosts);
  const first = Math.min(...held.map((name) => board.claimByHost.get(name)!.since));
  const on =
    total === 1
      ? fold(item.hosts)
      : held.length === total
        ? nodeCount(total)
        : `${held.length} of ${nodeCount(total)}`;
  const verb = holders.length === 1 && !holders[0].mine ? 'is' : 'are';
  return `${holderNames(holders)} ${verb} on ${on} since ${formatWhen(first, now, timeZone)}`;
}

/** "Back in production at 10:41 by alice, out 3 h 12"; with no time out known, without it. */
function backLine(back: BackRow, now: number, timeZone: string | undefined): string {
  const out = back.outSince === null ? '' : `, out ${formatDuration(back.at - back.outSince)}`;
  return `Back in production at ${formatWhen(back.at, now, timeZone)} by ${back.by}${out}`;
}

/** "On the 4 checked nodes: c[301-304].", which the controls act on. */
function checkedLine(names: string[]): string {
  if (names.length === 0) return 'No node checked.';
  if (names.length === 1) return `On the checked node: ${names[0]}.`;
  return `On the ${names.length} checked nodes: ${fold(names)}.`;
}

/** The panel on `node`'s item or return, or what it says once neither holds the node. */
export function IssuePanel({
  node,
  ops,
  onClose,
}: {
  node: string;
  ops: NowData;
  onClose(): void;
}) {
  // Operators and admins read the free text; a viewer, states and names.
  const { user, canRead, canWrite } = useRole();
  const snapshot = useSnapshot(selectSnapshot);
  const timeZone = useTimeZone();
  const { store } = useSource();
  // What the user writes from the panel, whatever item it shows.
  const queue = useStoreQueue();
  const claim = useClaim(queue);
  const { board } = ops;
  const { now } = snapshot;
  // Before the store has said who is on the nodes, there is nothing to take from anyone.
  const awaited = waitingForStore(snapshot.reads) !== null;

  // The whole item, whatever part of it the row was; else the return of the window. Its
  // nodes as a set too, once per snapshot: the checks below run over every host of the cluster.
  const { item, back, hosts, held } = useMemo(() => {
    const item = itemOfHost(ops.items, node) ?? null;
    const back =
      item === null
        ? (ops.stages.rows.find((row) => row.back?.hosts.includes(node) === true)?.back ?? null)
        : null;
    const hosts = item?.hosts ?? back?.hosts ?? null;
    return { item, back, hosts, held: new Set(hosts) };
  }, [ops.items, ops.stages.rows, node]);

  // From 1920 px, the list keeps enough room beside a wider panel. The one rule for the panel's width
  // and for the column of the causes: neither goes without the other.
  const { phone, widest } = useWindow();
  const causeColumn = widest && !phone && item !== null;

  // The last title it showed on this node, for "This issue is over": the public one for a viewer.
  const titles =
    item !== null
      ? { title: item.title, publicTitle: item.publicTitle }
      : back !== null
        ? { title: back.title ?? BACK_TITLE, publicTitle: BACK_TITLE }
        : null;
  const [last, setLast] = useState<{ node: string; title: string; publicTitle: string } | null>(
    null
  );
  if (
    titles !== null &&
    (last?.node !== node || last.title !== titles.title || last.publicTitle !== titles.publicTitle)
  ) {
    setLast({ node, ...titles });
  }
  const shown = titles ?? (last?.node === node ? last : null);
  const title = shown === null ? node : canRead ? shown.title : shown.publicTitle;

  // Every node starts checked, a node that joins the item too; a node that leaves it leaves the
  // selection. The panel moved to another node starts again. Not in the URL.
  const [unchecked, setUnchecked] = useState<{ node: string; hosts: ReadonlySet<string> }>({
    node,
    hosts: NONE_CHECKED,
  });
  const off = unchecked.node === node ? unchecked.hosts : NONE_CHECKED;
  if (hosts !== null && [...off].some((name) => !held.has(name))) {
    setUnchecked({ node, hosts: new Set([...off].filter((name) => held.has(name))) });
  }
  // In inventory order, as the item lists them.
  const checked = snapshot.hosts.filter((h) => held.has(h.name) && !off.has(h.name));

  // Where the focus goes: the panel's heading, and the row that holds the node.
  const body = useRef<HTMLDivElement>(null);
  const claimBox = useRef<HTMLSpanElement>(null);
  const dialog = useCallback(
    () => body.current?.closest<HTMLElement>('[role="dialog"]') ?? null,
    []
  );
  const heading = useRef<HTMLHeadingElement>(null);
  const backToRow = useMemo<RefObject<HTMLElement | null>>(
    () => ({
      get current() {
        return rowHolding(node);
      },
      set current(_) {},
    }),
    [node]
  );
  // The heading takes the focus as the panel opens, and as a click on a row moves it.
  useLayoutEffect(() => focusHeading(heading.current), [node]);
  // Closed with no row to go back to (a filter or another page of the table hides it, or its item
  // ended), the page heading takes the focus rather than <body>: after the drawer's own return,
  // which runs as the drawer leaves the page, before this cleanup.
  useEffect(() => () => focusIfLost(), []);
  // An item that ends under the panel takes its controls with it: the heading keeps the focus,
  // unless a dialog over the panel has it.
  const over = hosts === null;
  // Without fresh data of all that Now reads, a node it does not list may still have an issue.
  const waiting = ops.waiting.detected ?? null;
  useLayoutEffect(() => {
    if (!over) return;
    if (focusIsLost() || dialog()?.contains(document.activeElement) === true) {
      focusHeading(heading.current);
    }
  }, [over, dialog]);

  // The dialog of a menu item, and the nodes the actions of `yours.request` took for the user.
  const [request, setRequest] = useState<NodeActionRequest | null>(null);
  const [yours, setYours] = useState<{ request: NodeActionRequest | null; hosts: string[] }>({
    request: null,
    hosts: [],
  });
  const closeRequest = useCallback(() => setRequest(null), []);
  // A dialog gives the focus back to what opened it while it is in the panel, else to the heading.
  const open = (menuItem: MenuItem, opener: RefObject<HTMLElement | null>) => {
    setRequest({ item: menuItem, returnFocus: backToOpener(opener, () => heading.current) });
  };
  // Acting claims the nodes it acted on that nobody holds; a retry, nothing more, and the
  // result keeps saying what the action took. A Back row is nobody's. These claims have a queue of
  // their own: I'm done does not wait for them.
  const queueSent = useStoreQueue();
  const onSent = async (sent: SentAction) => {
    if (item === null || CLAIMS_NOTHING.has(sent.key)) return;
    let taken: string[] = [];
    // The result says it: no toast.
    const said = (result: string[]) => {
      taken = result;
      return null;
    };
    const key = claimKey(sent.hosts, false);
    await queueSent(key, said, () => store.claim(sent.hosts, user, false));
    if (taken.length === 0) return;
    setYours((now) => ({
      request,
      hosts: now.request === request ? [...new Set([...now.hosts, ...taken])] : taken,
    }));
  };
  // Said in the dialog that sent the action, not in one opened since.
  const note =
    yours.request !== request || yours.hosts.length === 0
      ? undefined
      : breakable(`${fold(yours.hosts)} ${yours.hosts.length === 1 ? 'is' : 'are'} now yours.`);

  // Take it, Take over… and I'm done. A claim takes its button with it: the button now in its
  // place takes the focus, from the panel or from the question Take over… asked. `from` had the
  // focus at the click, or when the question was asked.
  const [askedOver, setAskedOver] = useState<{ from: Element | null } | null>(null);
  const holders = askedOver !== null && item !== null ? othersOn(item.hosts, board) : [];
  if (askedOver !== null && (!canWrite || holders.length === 0)) setAskedOver(null);
  const [claimed, setClaimed] = useState<{
    node: string;
    from: Element | null;
  } | null>(null);
  // An answer about the item the panel has left moves nothing in this one.
  if (claimed !== null && claimed.node !== node) setClaimed(null);
  const focusClaim = useCallback(() => {
    const button = claimBox.current?.querySelector<HTMLElement>('button:not(:disabled)');
    if (button) button.focus();
    else focusHeading(heading.current);
  }, []);
  useEffect(() => {
    if (claimed === null) return;
    // Kept where the user put it, in the panel or out of it; the heading is where a dialog left it.
    const active = document.activeElement;
    const inPanel = dialog()?.contains(active) === true;
    const kept = inPanel ? !focusIsLost() : focusMoved(claimed.from);
    if (kept && active !== heading.current) return;
    focusClaim();
  }, [claimed, dialog, focusClaim]);
  // The board takes the button away with the focus, whatever the write's answer: before it, after a
  // failure (a claim kept though its answer was lost, a refusal whose board is late), or with no
  // write at all, when someone else takes the nodes.
  const claimButtonLost = useRef(false);
  const claimButton = useCallback((el: HTMLElement | null) => {
    if (el === null) return;
    return () => {
      if (document.activeElement === el) claimButtonLost.current = true;
    };
  }, []);
  useEffect(() => {
    if (!claimButtonLost.current) return;
    claimButtonLost.current = false;
    if (focusIsLost()) focusClaim();
  });
  const take = async (taking: string[], takeOver: boolean, from = document.activeElement) => {
    if ((await claim(taking, takeOver)) !== null) setClaimed({ node, from });
  };
  const release = async (mine: string[]) => {
    const from = document.activeElement;
    const write = () => store.release(mine, user);
    if (await queue(`release ${fold(mine)}`, `You are no longer on ${countedNames(mine)}`, write)) {
      setClaimed({ node, from });
    }
  };

  // The dialogs start from the item's title, which a viewer never reads: a viewer opens none.
  const context = canRead ? (item?.title ?? back?.title ?? null) : null;
  const free = item?.hosts.filter((name) => !board.claimByHost.has(name)) ?? [];
  const mine =
    item?.hosts.filter((name) => board.claimByHost.get(name)?.by === board.me.user) ?? [];

  return (
    <>
      <Drawer
        open
        onClose={onClose}
        side="end"
        width={causeColumn ? PANEL_WIDTH_WITH_CAUSES : PANEL_WIDTH}
        withBackdrop={false}
        returnFocus={backToRow}
      >
        <Drawer.Header title={title} titleRef={heading} onClose={onClose} />
        <Drawer.Body>
          <div ref={body} className="flex flex-col gap-6">
            {hosts === null ? (
              <EmptyState
                title={
                  waiting === null ? 'This issue is over' : missingTitle(waiting, now, timeZone)
                }
                description={
                  waiting === null || waiting.since !== null
                    ? `No item on Now holds ${node} now.`
                    : noDataText(waiting)
                }
              />
            ) : (
              <>
                <div className="flex flex-col gap-3">
                  <p className="flex flex-wrap items-center gap-2 text-sm">
                    {item !== null && <ChipBadge chip={item.chip} />}
                    <span>
                      {item !== null
                        ? itemLine(item, board, snapshot, timeZone)
                        : backLine(back!, now, timeZone)}
                    </span>
                  </p>
                  <RefreshError error={oldDetails(hosts, ops.details)} />
                  {/* The panel shows the jobs on a site with the Slurm pack alone. */}
                  {hasSlurm(snapshot) && (
                    <RefreshError error={readRefreshError(snapshot.reads.jobs, SLURMRESTD)} />
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    {item !== null && !awaited && (
                      <span ref={claimBox} className="contents">
                        {mine.length > 0 && (
                          <OperatorButton
                            ref={claimButton}
                            variant="secondary"
                            onClick={() => release(mine)}
                          >
                            I'm done
                          </OperatorButton>
                        )}
                        {free.length > 0 && (
                          <OperatorButton ref={claimButton} onClick={() => take(free, false)}>
                            Take it
                          </OperatorButton>
                        )}
                        {free.length === 0 && mine.length === 0 && (
                          <OperatorButton
                            ref={claimButton}
                            onClick={() => setAskedOver({ from: document.activeElement })}
                          >
                            Take over…
                          </OperatorButton>
                        )}
                      </span>
                    )}
                    {/* The claim button is the panel's one primary action (A2). */}
                    <NodeMenus hosts={checked} onOpen={open} probeVariant="secondary" />
                  </div>
                  <p className="text-sm wrap-anywhere text-(--color-text-secondary)">
                    {breakable(checkedLine(checked.map((h) => h.name)))}
                  </p>
                </div>
                <IssueNodes
                  item={item}
                  hosts={hosts}
                  board={board}
                  details={ops.details}
                  causeColumn={causeColumn}
                  unchecked={off}
                  onUncheck={(left) => setUnchecked({ node, hosts: left })}
                />
                {item !== null && (
                  <IssueFacts item={item} items={ops.items} board={board} onExpire={open} />
                )}
                {/* Keyed by the node: a comment being typed stays with the item it was typed on, and
                    the panel moved to another row starts an empty one. Not by the nodes, or a node
                    joining the item would wipe it. */}
                {canRead && (
                  <Thread
                    key={node}
                    queue={queue}
                    hosts={hosts}
                    // A return has one time for all its nodes.
                    since={
                      new Map(
                        hosts.map((name) => [
                          name,
                          item !== null ? boundOf(item, name) : (back!.outSince ?? 0),
                        ])
                      )
                    }
                  />
                )}
              </>
            )}
          </div>
        </Drawer.Body>
        {hosts !== null && (
          <Drawer.Footer>
            <Link href={`/hosts?${new URLSearchParams({ nodes: fold(hosts) })}`}>
              Show these hosts
            </Link>
          </Drawer.Footer>
        )}
      </Drawer>
      <NodeActionDialogs
        request={request}
        alertname={item === null ? null : alertOf(item.cause)}
        context={context}
        prefill={context === null ? '' : `${context}, `}
        onClose={closeRequest}
        onSent={onSent}
        resultNote={note}
      />
      {askedOver !== null && holders.length > 0 && canWrite && item !== null && (
        <TakeOverDialog
          hosts={item.hosts}
          holders={holders}
          onClose={() => setAskedOver(null)}
          onConfirm={() => {
            setAskedOver(null);
            void take(item.hosts, true, askedOver.from);
          }}
        />
      )}
    </>
  );
}
