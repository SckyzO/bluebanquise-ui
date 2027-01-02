// What the result of an action is drawn with: the bar and its counts, a box per group of nodes, and
// the line of the nodes that are done.
import { Badge, Button, Clipboard, NodeStateBar, Tag } from '@sckyzo/cosmos-react';
import { Check, ChevronDown, Clock, List, LoaderCircle, type LucideProps } from 'lucide-react';
import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useMatch, useNavigate } from 'react-router';
import { useRole } from '../../app/role';
import { countText } from '../../data/clusterSize';
import { fold, namesText } from '../../data/nodeset';
import { breakable } from '../breakable';
import { pageOf } from '../table/pageOf';
import type { Group } from './sentResult';

const nodes = (n: number) => (n === 1 ? '1 node' : `${countText(n)} nodes`);

/** The most characters of a set in a box: about ten lines. A longer one names a few and counts. */
const SET_MAX = 600;
/** The most nodes that a box draws one by one, each with its link. Past it, their set. */
const TAGS_MAX = 200;

const setText = (hosts: string[]): string => {
  const set = fold(hosts);
  return set.length > SET_MAX ? namesText(hosts) : set;
};

const STATES = [
  { id: 'failed', label: 'Failed', intent: 'danger' as const, dot: 'bg-red-500' },
  {
    id: 'done',
    label: 'Done',
    intent: 'success' as const,
    dot: 'bg-green-600 dark:bg-green-500',
  },
  { id: 'running', label: 'Running', intent: 'info' as const, dot: 'bg-blue-500' },
  {
    id: 'lost',
    label: 'No result',
    intent: 'warning' as const,
    dot: 'bg-amber-600 dark:bg-amber-500',
  },
  {
    id: 'waiting',
    label: 'Not sent yet',
    intent: 'neutral' as const,
    dot: 'bg-gray-500 dark:bg-gray-600',
  },
  {
    id: 'notSent',
    label: 'Not sent',
    intent: 'warning' as const,
    dot: 'bg-amber-600 dark:bg-amber-500',
  },
];

export type Counts = Record<'failed' | 'done' | 'running' | 'lost' | 'waiting' | 'notSent', number>;

/**
 * How many nodes are at each point, in a bar and in words. "Failed 0" and "Done 0" are said too, but
 * only once the packs have said something of a node (`isKnown`). `waitingLabel` is what the nodes that
 * go later are.
 */
export function Counted({
  counts,
  isKnown,
  waitingLabel,
}: {
  counts: Counts;
  isKnown: boolean;
  waitingLabel: string;
}) {
  const said = STATES.filter(
    ({ id }) => counts[id as keyof Counts] > 0 || (isKnown && (id === 'failed' || id === 'done'))
  );
  return (
    <div>
      {/* The words under it say the same. */}
      <div aria-hidden="true">
        <NodeStateBar
          states={STATES}
          counts={counts}
          className="h-2.5! dark:[&_[data-state=waiting]>span]:bg-gray-600"
        />
      </div>
      <ul
        aria-label="Nodes by state"
        className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-(--color-text-secondary)"
      >
        {said.map(({ id, label, dot }) => (
          <li key={id} className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className={`size-2 rounded-full forced-color-adjust-none ${dot}`}
            />
            {id === 'waiting' ? waitingLabel : label}{' '}
            <b className="font-semibold text-(--color-text-primary)">
              {countText(counts[id as keyof Counts])}
            </b>
          </li>
        ))}
      </ul>
    </div>
  );
}

const Turning = ({ className, ...props }: LucideProps) => (
  <LoaderCircle {...props} className={`${className} animate-spin motion-reduce:animate-none`} />
);

const LOOKS = {
  failed: { intent: 'danger', icon: undefined },
  lost: { intent: 'warning', icon: undefined },
  notSent: { intent: 'warning', icon: undefined },
  running: { intent: 'info', icon: Turning },
  waiting: { intent: 'neutral', icon: Clock },
} as const;

/** What opens the page of these nodes, and closes the dialog; null when there is none to open. */
export function useOpen(onClose: () => void) {
  const navigate = useNavigate();
  const { canRead } = useRole();
  // The host whose page is under the dialog: "Open c017" there would open the page already shown.
  const here = useMatch('/hosts/:name/*')?.params.name;
  return (hosts: string[]): (() => void) | null => {
    const page = pageOf(hosts, fold(hosts), canRead);
    if (page === null || (hosts.length === 1 && hosts[0] === here)) return null;
    return () => {
      onClose();
      void navigate(page);
    };
  };
}

/**
 * The nodes at one point: how many, why, and which. The ones that failed each open their page. But
 * for the nodes still to come, they are copied or opened together, beside `children`, the buttons that
 * send them again.
 */
export function NodesBox({
  look,
  why,
  hosts,
  isOnly,
  onClose,
  children,
}: {
  look: keyof typeof LOOKS;
  /** Cut where it names the node, as `Failure`. */
  why: string[];
  hosts: string[];
  /** The one node of the action, which the title names. */
  isOnly: boolean;
  onClose(): void;
  children?: ReactNode;
}) {
  const whyId = useId();
  const open = useOpen(onClose)(hosts);
  const { canRead } = useRole();
  // The last copy, and whether the browser did it; `n` tells it from the one before, to say it again.
  const [copy, setCopy] = useState<{ n: number; done: boolean } | null>(null);
  const onCopy = (done: boolean) => setCopy((last) => ({ n: (last?.n ?? 0) + 1, done }));
  const { intent, icon } = LOOKS[look];
  const many = hosts.length > 1;
  const isToCome = look === 'running' || look === 'waiting';
  const hasTags = (look === 'failed' || look === 'lost') && hosts.length <= TAGS_MAX;
  return (
    <div
      role="group"
      aria-labelledby={whyId}
      className="rounded-lg border border-(--color-border) bg-(--color-bg-base) p-4"
    >
      <div className="flex items-center gap-2.5">
        <Badge intent={intent} icon={icon} className="shrink-0">
          {nodes(hosts.length)}
        </Badge>
        <p id={whyId} className="min-w-0 flex-1 text-sm font-medium wrap-anywhere">
          {why.map((part, i) => (
            <Fragment key={i}>
              {i > 0 && <span className="text-(--color-text-secondary) italic">node</span>}
              {part}
            </Fragment>
          ))}
        </p>
      </div>
      {!isOnly && !hasTags && (
        <p className="mt-2 font-mono text-sm wrap-anywhere text-(--color-text-secondary)">
          {breakable(setText(hosts))}
        </p>
      )}
      {!isOnly && hasTags && (
        // The router prevents the browser's own answer to the clicks it follows, and to no other: the
        // dialog stays for a node opened in another tab.
        <ul
          aria-label="Nodes"
          className="mt-3 flex flex-wrap gap-1.5"
          onClick={(e) => {
            if (e.defaultPrevented) onClose();
          }}
        >
          {hosts.map((host) => (
            <li key={host} className="min-w-0">
              <Tag
                size="sm"
                className="font-mono [&_a]:no-underline"
                href={pageOf([host], host, canRead) ?? undefined}
              >
                {host}
              </Tag>
            </li>
          ))}
        </ul>
      )}
      {!isToCome && (many || open !== null || children) && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {children}
          {many && (
            <Clipboard
              variant="button"
              buttonVariant="secondary"
              buttonSize="xs"
              value={fold(hosts)}
              labels={{
                copy: `Copy the ${countText(hosts.length)}`,
                copied: 'Copied',
                failed: 'Failed',
              }}
              onCopy={() => onCopy(true)}
              onError={() => onCopy(false)}
            />
          )}
          {open !== null && (
            <Button variant="secondary" size="xs" icon={List} onClick={open}>
              {many ? 'Open in Hosts' : `Open ${hosts[0]}`}
            </Button>
          )}
          {copy !== null && !copy.done && (
            <p key={copy.n} role="alert" className="text-xs text-red-700 dark:text-red-400">
              The browser refused the copy. Select the names and copy them.
            </p>
          )}
          <p role="status" className="sr-only">
            {copy !== null && copy.done && <span key={copy.n}>Copied</span>}
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * How many nodes are done, with their names once asked for, or at once when there is nothing else to
 * read (`shown`) and they are short. Alertmanager's answers take the place of the names: they say which
 * silence ended on which node.
 */
export function Done({
  hosts,
  answers,
  shown,
}: {
  hosts: string[];
  answers: readonly Group[];
  shown: boolean;
}) {
  const [asked, setAsked] = useState(false);
  const names = useRef<HTMLDivElement>(null);
  // The button goes with the click: the names it gave take its focus.
  useEffect(() => {
    if (asked) names.current?.focus();
  }, [asked]);
  const set = fold(hosts);
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-sm">
      <Check aria-hidden="true" className="size-4 text-green-600 dark:text-green-400" />
      <span>{nodes(hosts.length)} done</span>
      {asked || (shown && set.length <= SET_MAX) ? (
        <div
          ref={names}
          tabIndex={-1}
          className="basis-full wrap-anywhere text-(--color-text-secondary) outline-none"
        >
          {answers.length === 0 ? (
            <p className="font-mono">{breakable(set)}</p>
          ) : (
            answers.map(({ why, hosts: on }) => (
              <p key={why}>
                {why}: <span className="font-mono">{breakable(fold(on))}</span>
              </p>
            ))
          )}
        </div>
      ) : (
        <Button variant="link" size="sm" icon={ChevronDown} onClick={() => setAsked(true)}>
          Show {hosts.length === 1 ? 'it' : `the ${countText(hosts.length)}`}
        </Button>
      )}
    </div>
  );
}
