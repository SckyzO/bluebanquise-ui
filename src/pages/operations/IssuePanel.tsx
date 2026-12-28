// The issue panel (spec §6): opened from a row of Now (`?issue=<node>`), on the whole item that
// holds the node, else on the return to production of the window that holds it (D11). Its header
// and its claim, the host page's controls on the checked nodes, the nodes, what they have in
// common, the thread, and Show these hosts. A drawer with no backdrop: the table stays in reach
// beside it. A viewer reads states and names only (spec §12): the public titles, the nodes as text,
// no thread, and every action disabled. An action the source cannot do is absent, and so are the
// thread and who is on the nodes without a store.
import { Button, Drawer, EmptyState, Link, type ColumnDef } from '@sckyzo/cosmos-react';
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
import { cellState, shownSlurmState } from '../../components/mapLayers';
import { NodeStateBadge } from '../../components/NodeStateBadge';
import { OperatorButton } from '../../components/OperatorButton';
import { RefreshError } from '../../components/RefreshError';
import { menuItems, type MenuItem } from '../../components/actions/menuItems';
import {
  NodeActionDialogs,
  type NodeActionRequest,
} from '../../components/actions/NodeActionDialogs';
import { NodeMenus } from '../../components/actions/NodeMenus';
import type { SendKey, SentAction } from '../../components/actions/useBatches';
import { AppTable } from '../../components/table/AppTable';
import { NodeSet, Nothing, Person } from '../../components/table/cells';
import { nameWidth } from '../../components/table/widths';
import { useStoreQueue } from '../../components/useStoreWrite';
import { formatDuration } from '../../data/age';
import { jobsOnHosts } from '../../data/jobsOnHosts';
import type { Board, Host, Snapshot, SlurmJob } from '../../data/model';
import { expand, fold } from '../../data/nodeset';
import { noDataText, waitingForStore } from '../../data/noData';
import { hasOperation, hasSlurm } from '../../data/packs';
import type { ProductionStep } from '../../data/production';
import { useSnapshot, useSource, type Can } from '../../data/source';
import { claimKey, focusMoved, othersOn, useClaim } from './claim';
import { factsOf, whoIsOn } from './facts';
import { alertOf, itemOfHost } from './issues';
import { ChipBadge } from './ItemsTable';
import { missingTitle } from './missing';
import { oldDetails } from './oldDetails';
import { nodeCount } from './planned';
import { rowHolding } from './rowFocus';
import { BACK_TITLE, holderNames } from './rows';
import { boundOf, nextStep, stepsOfHosts, whoOf } from './stages';
import { TakeOverDialog } from './TakeOverDialog';
import { Thread } from './Thread';
import type { BackRow, Item } from './types';
import type { NowData } from './useOperations';

const selectSnapshot = (s: Snapshot) => s;

// Muting an alert for the team, or ending a silence, is not taking the problem: they claim nothing.
// Nor does Add note, whose dialog sends no action.
const CLAIMS_NOTHING: ReadonlySet<SendKey> = new Set<SendKey>(['silence', 'expireSilence']);

const NONE_CHECKED: ReadonlySet<string> = new Set();

const MUTED = 'text-(--color-text-muted)';

// O3's width (R-F1), past the largest size of a drawer. The screen caps it: at 390 px the panel
// takes the whole width. The end-to-end test measures it.
const PANEL_WIDTH = 'w-[45rem]';

/**
 * "4 nodes, since 11:08 (12 min), nobody on it", "started by alice" for a maintenance nobody
 * holds; with someone on it, "mlefevre is on 3 of 4 nodes since 09:10", from the first claim. A
 * start that is the snapshot's time is no age to say. Without a store, before it has answered, or
 * on a maintenance whose detail is not read, the line does not say that nobody is.
 */
function itemLine(
  item: Item,
  board: Board,
  { now, reads }: Snapshot,
  timeZone: string | undefined,
  can: Can
): string {
  const { holders } = whoOf(item, item.hosts, board, waitingForStore(can, reads) !== null);
  const total = item.hosts.length;
  if (holders.length === 0) {
    const since = item.startIsFallback
      ? []
      : [`since ${formatWhen(item.start, now, timeZone)} (${formatDuration(now - item.start)})`];
    const who = whoIsOn(item, board, can, reads);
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

/** A node's state in Slurm, or that Slurm does not have it. */
function SlurmState({ host, snapshot }: { host: Host; snapshot: Snapshot }) {
  const state = shownSlurmState(host, snapshot.reads.slurmSummary.asOf !== null);
  return state === 'none' ? (
    <span className={MUTED}>Not a Slurm node</span>
  ) : (
    <NodeStateBadge layer="slurm" state={state} />
  );
}

/** "On the 4 checked nodes: c[301-304].", which the controls act on. */
function checkedLine(names: string[]): string {
  if (names.length === 0) return 'No node checked.';
  if (names.length === 1) return `On the checked node: ${names[0]}.`;
  return `On the ${names.length} checked nodes: ${fold(names)}.`;
}

/** How many running jobs each of `hosts` runs: each job's node set read once. */
function jobsPerHost(running: readonly SlurmJob[], hosts: readonly string[]): Map<string, number> {
  const counts = new Map(hosts.map((name) => [name, 0]));
  // The jobs on one of them, whose node sets read.
  for (const job of jobsOnHosts(running, hosts).jobs) {
    for (const name of expand(job.nodes)) {
      const n = counts.get(name);
      if (n !== undefined) counts.set(name, n + 1);
    }
  }
  return counts;
}

/** A node's cause: the words of its cell, and the whole of it in the cell's title. */
interface Cause {
  text: string;
  title: string;
}

/**
 * A node's own signal in words, short enough for one line (R-F2): in maintenance, its first step
 * back not done, named by its id (rework PR 4 adds a step: no count is assumed); a latched check
 * with how long ago; the signal's label, an alert's name or a Slurm state and reason. An alert's
 * summary, which names the node again, is in the title. A viewer reads the public label, and the
 * step and the time, which are no free text.
 */
function causeOf(
  host: Host,
  item: Item,
  steps: ReadonlyMap<string, ProductionStep[]> | null,
  now: number,
  canRead: boolean
): Cause | null {
  const said = (text: string, title = text): Cause => ({ text, title });
  const list = steps?.get(host.name);
  const next = list === undefined ? null : nextStep(list);
  if (next !== null) return said(`Step ${next.index + 1}: ${next.name}`);
  const signal = item.signals.get(host.name);
  if (signal === undefined) return null;
  if (signal.cause.startsWith('check:') && host.latched && !signal.atIsFallback) {
    return said(`${signal.publicLabel} latched ${formatDuration(now - signal.at)} ago`);
  }
  if (!canRead) return said(signal.publicLabel);
  const { label, summary } = signal;
  return said(label, summary ? `${label}: ${summary}` : label);
}

/**
 * The nodes, each with its cause, its Slurm state, its running jobs, its power and who holds it,
 * every node checked but `unchecked` where they are `selectable`. A Back row's nodes have no cause.
 * No column for a pack the site does not have, for the jobs before Slurm has given them, nor for
 * who without a store.
 */
function IssueNodes({
  item,
  hosts,
  board,
  details,
  unchecked,
  selectable,
  onUncheck,
}: {
  item: Item | null;
  hosts: string[];
  board: Board;
  details: NowData['details'];
  unchecked: ReadonlySet<string>;
  selectable: boolean;
  onUncheck(hosts: ReadonlySet<string>): void;
}) {
  const { canRead } = useRole();
  const { can } = useSource();
  const snapshot = useSnapshot(selectSnapshot);
  const { now } = snapshot;
  const awaited = waitingForStore(can, snapshot.reads) !== null;
  // Per snapshot, not per check: the steps are Now's, read from its details; the jobs every
  // running job.
  const steps = useMemo(
    () => (item?.kind === 'maintenance' ? stepsOfHosts(item.hosts, snapshot, details) : null),
    [item, snapshot, details]
  );
  const jobs = useMemo(
    () => jobsPerHost(snapshot.jobs.running, hosts),
    [snapshot.jobs.running, hosts]
  );
  // One line per node (R-F2), each column as wide as what it shows: "Not a Slurm node", "BMC error".
  // Cause takes the rest, 12rem at least, which most causes fill whole; in the 45rem panel the table
  // then scrolls sideways to Who, and Node stays in view. A Back row's nodes have no signal: no Cause.
  const columns = useMemo<ColumnDef<Host>[]>(
    () => [
      {
        key: 'node',
        label: 'Node',
        width: nameWidth(hosts, 5),
        pin: 'start',
        render: (h) => <NodeSet hosts={[h.name]} />,
      },
      ...(item === null
        ? []
        : [
            {
              key: 'cause',
              label: 'Cause',
              minWidth: '12rem',
              render: (h: Host) => {
                const cause = causeOf(h, item, steps, now, canRead);
                if (cause === null) return <Nothing word="none" />;
                return (
                  <span className="block truncate" title={cause.title}>
                    {cause.text}
                  </span>
                );
              },
            },
          ]),
      ...(hasSlurm(snapshot)
        ? [
            {
              key: 'slurm',
              label: 'Slurm',
              width: '9rem',
              render: (h: Host) => <SlurmState host={h} snapshot={snapshot} />,
            },
          ]
        : []),
      ...(snapshot.reads.jobs.asOf !== null
        ? [
            {
              key: 'jobs',
              label: 'Jobs',
              width: '4rem',
              align: 'end' as const,
              render: (h: Host) => jobs.get(h.name) ?? 0,
            },
          ]
        : []),
      ...(hasOperation(snapshot)
        ? [
            {
              key: 'power',
              label: 'Power',
              width: '8rem',
              render: (h: Host) => (
                <NodeStateBadge layer="power" state={cellState(h, 'power', snapshot)} />
              ),
            },
          ]
        : []),
      ...(can.store
        ? [
            {
              key: 'who',
              label: 'Who',
              width: '7.5rem',
              render: (h: Host) => {
                const by = board.claimByHost.get(h.name)?.by;
                if (by !== undefined) return <Person user={by} />;
                return awaited ? <Nothing word="unknown" /> : <span className={MUTED}>nobody</span>;
              },
            },
          ]
        : []),
    ],
    [hosts, canRead, can.store, awaited, item, steps, now, jobs, snapshot, board]
  );
  // The card of a node opens nothing: its name stays a link.
  const phone = useCallback(
    (h: Host) => {
      const cause = item === null ? null : causeOf(h, item, steps, now, canRead);
      const count = snapshot.reads.jobs.asOf === null ? null : (jobs.get(h.name) ?? 0);
      const by = board.claimByHost.get(h.name)?.by ?? (awaited ? null : 'nobody');
      const second = [
        cause?.text ?? null,
        count === null ? null : `${count} job${count === 1 ? '' : 's'}`,
        can.store ? (by === board.me.user ? 'you' : by) : null,
      ].filter((fact) => fact !== null);
      return {
        first: (
          <>
            <NodeSet hosts={[h.name]} />
            {hasSlurm(snapshot) && <SlurmState host={h} snapshot={snapshot} />}
          </>
        ),
        second: second.length > 0 ? second.join(' · ') : null,
      };
    },
    [canRead, can.store, awaited, item, steps, now, jobs, snapshot, board]
  );
  // In inventory order, as the item lists them.
  const held = new Set(hosts);
  const rows = snapshot.hosts.filter((h) => held.has(h.name));
  const selection = new Set(hosts.filter((name) => !unchecked.has(name)));

  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">Nodes</h3>
      <AppTable
        place="card"
        aria-label="Nodes"
        rows={rows}
        columns={columns}
        phone={phone}
        rowKey={(h) => h.name}
        selectable={selectable}
        selection={selection}
        onSelectionChange={(kept) => onUncheck(new Set(hosts.filter((name) => !kept.has(name))))}
        // An item is a rack or a storm group at most: every node is on one page.
        pagination={false}
      />
    </section>
  );
}

/**
 * What the nodes of `item` have in common (`factsOf`), and Expire… on a silence for an operator:
 * the menu's dialog, on the item's nodes (D6), which `onExpire` opens.
 */
function IssueFacts({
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
    const facts = factsOf(item, snapshot, items, board, canRead, timeZone, can);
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
  const { store, can } = useSource();
  // With nothing to do on the nodes, the panel has no control and no box to check.
  const controls = can.actions || can.silences || can.store;
  // What the user writes from the panel, whatever item it shows.
  const queue = useStoreQueue();
  const claim = useClaim(queue);
  const { board } = ops;
  const { now } = snapshot;
  // Before the store has said who is on the nodes, there is nothing to take from anyone.
  const awaited = waitingForStore(can, snapshot.reads) !== null;

  // The whole item, whatever part of it the row was; else the return of the window (D11). Its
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
  // The drawer's title, which names it: Cosmos gives no handle on it (docs/cosmos-ports.md).
  const heading = useCallback(() => {
    const id = dialog()?.getAttribute('aria-labelledby');
    return id ? document.getElementById(id) : null;
  }, [dialog]);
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
  useLayoutEffect(() => focusHeading(heading()), [node, heading]);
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
      focusHeading(heading());
    }
  }, [over, dialog, heading]);

  // The dialog of a menu item, and the nodes the actions of `yours.request` took for the user.
  const [request, setRequest] = useState<NodeActionRequest | null>(null);
  const [yours, setYours] = useState<{ request: NodeActionRequest | null; hosts: string[] }>({
    request: null,
    hosts: [],
  });
  const closeRequest = useCallback(() => setRequest(null), []);
  // A dialog gives the focus back to what opened it while it is in the panel, else to the heading.
  const open = (menuItem: MenuItem, opener: RefObject<HTMLElement | null>) => {
    setRequest({
      item: menuItem,
      returnFocus: {
        get current() {
          const el = opener.current;
          return el?.isConnected === true ? el : heading();
        },
        set current(_) {},
      },
    });
  };
  // Acting claims the nodes it acted on that nobody holds (spec §7); a retry, nothing more, and the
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
      : `${fold(yours.hosts)} ${yours.hosts.length === 1 ? 'is' : 'are'} now yours.`;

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
    else focusHeading(heading());
  }, [heading]);
  useEffect(() => {
    if (claimed === null) return;
    // Kept where the user put it, in the panel or out of it; the heading is where a dialog left it.
    const active = document.activeElement;
    const inPanel = dialog()?.contains(active) === true;
    const kept = inPanel ? !focusIsLost() : focusMoved(claimed.from);
    if (kept && active !== heading()) return;
    focusClaim();
  }, [claimed, dialog, heading, focusClaim]);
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
    const set = fold(mine);
    const write = () => store.release(mine, user);
    if (await queue(`release ${set}`, `You are no longer on ${set}`, write)) {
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
        width={PANEL_WIDTH}
        withBackdrop={false}
        returnFocus={backToRow}
      >
        <Drawer.Header title={title} onClose={onClose} />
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
                        ? itemLine(item, board, snapshot, timeZone, can)
                        : backLine(back!, now, timeZone)}
                    </span>
                  </p>
                  <RefreshError error={oldDetails(hosts, ops.details)} />
                  {controls && (
                    <>
                      <div className="flex flex-wrap items-center gap-2">
                        {item !== null && !awaited && (
                          <span ref={claimBox} className="contents">
                            {mine.length > 0 && (
                              <OperatorButton
                                ref={claimButton}
                                needs="store"
                                variant="secondary"
                                onClick={() => release(mine)}
                              >
                                I'm done
                              </OperatorButton>
                            )}
                            {free.length > 0 && (
                              <OperatorButton
                                ref={claimButton}
                                needs="store"
                                onClick={() => take(free, false)}
                              >
                                Take it
                              </OperatorButton>
                            )}
                            {free.length === 0 && mine.length === 0 && (
                              <OperatorButton
                                ref={claimButton}
                                needs="store"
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
                      <p className="text-sm text-(--color-text-secondary)">
                        {checkedLine(checked.map((h) => h.name))}
                      </p>
                    </>
                  )}
                </div>
                <IssueNodes
                  item={item}
                  hosts={hosts}
                  board={board}
                  details={ops.details}
                  unchecked={off}
                  selectable={controls}
                  onUncheck={(left) => setUnchecked({ node, hosts: left })}
                />
                {item !== null && (
                  <IssueFacts item={item} items={ops.items} board={board} onExpire={open} />
                )}
                {/* Keyed by the node: a comment being typed stays with the item it was typed on, and
                    the panel moved to another row starts an empty one. Not by the nodes, or a node
                    joining the item would wipe it. */}
                {canRead && can.store && (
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
