import { Badge, Tooltip } from '@sckyzo/cosmos-react';
import { Layers } from 'lucide-react';
import { useMemo, useRef, type ReactNode } from 'react';
import type { GroupKind, ProbeConfig } from '../../data/model';
import { Panel } from '../../components/Panel';
import {
  KIND_LABELS,
  ON_FAIL_KEY,
  drainsNode,
  groupBlocks,
  isProbe,
  type Line,
} from './probeSources';

const KIND_SWATCHES: Record<GroupKind, string> = {
  function: 'bg-brand-500',
  hardware: 'bg-cyan-500',
  os: 'bg-violet-500',
  custom: 'bg-gray-400',
};

/** The round mark at the start of a block: its place in the merge order. */
function Mark({ on = false, children }: { on?: boolean; children: ReactNode }) {
  return (
    <span
      className={`grid size-5.5 shrink-0 place-items-center rounded-full text-xs font-semibold ${
        on
          ? 'bg-brand-500 text-white'
          : 'bg-gray-100 text-gray-700 dark:bg-white/10 dark:text-gray-300'
      }`}
    >
      {children}
    </span>
  );
}

/**
 * An on-fail command on one line, struck through when it lost; its full text in a tooltip, on hover
 * and on keyboard focus.
 */
function Command({ command, lost }: { command: string; lost: boolean }) {
  return (
    <span className="max-w-75 min-w-0">
      <Tooltip
        block
        maxWidth="max-w-[min(40rem,90vw)]"
        content={<span className="font-mono wrap-anywhere">{command}</span>}
      >
        <span
          tabIndex={0}
          className={`focus-visible:focus-indicator block cursor-help truncate rounded-md border border-(--color-border) bg-gray-50 px-2 py-0.5 font-mono text-xs dark:bg-black/20 ${
            lost
              ? 'line-through'
              : 'text-(--color-text-primary) underline decoration-dotted underline-offset-3'
          }`}
        >
          {command}
        </span>
      </Tooltip>
    </span>
  );
}

/** The name of a setting and the value the group gives it. */
function SettingText({ line }: { line: Line }) {
  const { key, name, value, wonBy } = line;
  if (isProbe(line)) {
    return (
      <>
        {name}
        {value !== '' && (
          <>
            {' '}
            <span className={wonBy === null ? 'text-amber-700 dark:text-amber-400' : undefined}>
              {value}
            </span>
          </>
        )}
      </>
    );
  }
  return (
    <>
      <span className="shrink-0">{name}</span>{' '}
      {key === ON_FAIL_KEY ? (
        <Command command={value} lost={wonBy !== null} />
      ) : (
        <b className={wonBy === null ? 'font-medium text-(--color-text-primary)' : 'font-medium'}>
          {value}
        </b>
      )}
    </>
  );
}

/** A setting of a group: struck through when a later group wins. */
function SettingLine({ line }: { line: Line }) {
  const { wonBy, overrides } = line;
  const look = !isProbe(line)
    ? 'flex min-w-0 items-baseline gap-2 text-sm wrap-anywhere'
    : wonBy === null
      ? 'min-w-0 font-mono text-(--color-text-primary) wrap-anywhere'
      : 'min-w-0 font-mono wrap-anywhere';
  return (
    <li className="flex flex-wrap items-baseline gap-x-2 text-xs text-(--color-text-secondary)">
      {wonBy === null ? (
        <span className={look}>
          <SettingText line={line} />
        </span>
      ) : (
        <>
          <s className={look}>
            <SettingText line={line} />
          </s>{' '}
          <span className="sr-only">overridden, </span>
          <span>{wonBy} wins</span>
        </>
      )}
      {overrides.length > 0 && <span>overrides {overrides.join(', ')}</span>}
      {/* The other probes go over SSH, to the host itself. */}
      {line.key === 'probes.check_bmc' && wonBy === null && <span>on the management host</span>}
    </li>
  );
}

/** `On, from fn_gpu`: a merged value and the group that gives it. */
function From({ group, children }: { group: string | null; children: ReactNode }) {
  return (
    <dd className="min-w-0 wrap-anywhere">
      {children}, {group === null ? "the role's default" : `from ${group}`}
    </dd>
  );
}

/**
 * The inventory groups that set a host's probes, in merge order: what each gives, what a later one
 * overrides, and the result. `onLight` gets the group whose checks the list beside it marks: the
 * last one pointed at or focused.
 */
export function ProbeSources({
  host,
  config,
  checks,
  lit,
  onLight,
}: {
  host: string;
  config: ProbeConfig;
  /** How many checks a pass runs on the host. */
  checks: number;
  /** The group whose checks are marked in the list, null for none. */
  lit: string | null;
  onLight: (group: string | null) => void;
}): ReactNode {
  const blocks = useMemo(() => groupBlocks(config), [config]);
  // Where each one is now: the last to move gives the light, and leaves it to the other.
  const pointed = useRef<string | null>(null);
  const focused = useRef<string | null>(null);
  const point = (name: string | null) => {
    pointed.current = name;
    onLight(name ?? focused.current);
  };
  const focus = (name: string | null) => {
    focused.current = name;
    onLight(name ?? pointed.current);
  };
  const { driftCheck, onFail, sshUser } = config;

  return (
    <Panel
      title="Where the probes come from"
      icon={Layers}
      sub={`${host}'s groups, in merge order. For one probe name the later group wins.`}
    >
      <div className="-mt-2 divide-y divide-(--color-border)">
        {config.gate && (
          <div className="flex items-center gap-3 py-3">
            <span aria-hidden>
              <Mark>·</Mark>
            </span>
            <p className="flex min-w-0 flex-wrap items-center gap-x-2 text-sm">
              <Badge shape="rounded" className="border border-(--color-border)">
                Built in
              </Badge>{' '}
              the SSH gate, on every host
            </p>
          </div>
        )}
        <ol aria-label="Groups, in merge order" className="divide-y divide-(--color-border)">
          {blocks.map(({ name, kind, hosts, lines }, i) => (
            <li
              key={name}
              className="flex gap-3 py-3"
              // Not onMouseEnter: a scroll fires it too, as the focus moves, under a pointer at rest.
              onMouseMove={() => point(name)}
              onMouseLeave={() => point(null)}
              onFocus={() => focus(name)}
              onBlur={() => focus(null)}
            >
              <Mark on={lit === name}>{i + 1}</Mark>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                  <span
                    tabIndex={0}
                    className="focus-visible:focus-indicator inline-flex min-w-0 rounded-md"
                  >
                    <Badge
                      intent="brand"
                      shape="rounded"
                      className="border-brand-200 dark:border-brand-500/40 border font-mono font-medium! wrap-anywhere"
                    >
                      {name}
                    </Badge>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span aria-hidden className={`size-2 rounded-xs ${KIND_SWATCHES[kind]}`} />
                    {KIND_LABELS[kind]}
                  </span>
                  <span className="ms-auto text-(--color-text-secondary)">
                    {hosts} {hosts === 1 ? 'host' : 'hosts'}
                  </span>
                </div>
                {lines.length > 0 && (
                  <ul className="mt-2 flex flex-col gap-1">
                    {lines.map((line) => (
                      <SettingLine key={line.key} line={line} />
                    ))}
                  </ul>
                )}
              </div>
            </li>
          ))}
        </ol>
      </div>
      <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3.5 gap-y-1.5 rounded-lg border border-(--color-border) bg-gray-50 px-3.5 py-3 text-sm dark:bg-black/20 [&_dt]:text-(--color-text-secondary)">
        <dt>Result</dt>
        <dd>
          {checks} {checks === 1 ? 'check' : 'checks'}
        </dd>
        <dt>Drift check</dt>
        <From group={driftCheck.group}>{driftCheck.value ? 'On' : 'Off'}</From>
        <dt>On fail</dt>
        {onFail === null ? (
          <dd>None</dd>
        ) : (
          <From group={onFail.group}>{drainsNode(onFail.value) ? 'drain' : 'Yes'}</From>
        )}
        <dt>SSH user</dt>
        <From group={sshUser.group}>
          <span className="font-mono text-xs">{sshUser.value}</span>
        </From>
      </dl>
      <p className="mt-4 text-sm text-(--color-text-secondary)">
        Set in the inventory:{' '}
        {blocks.map(({ name }, i) => (
          <span key={name}>
            {i > 0 && ', '}
            <span className="font-mono text-xs wrap-anywhere text-(--color-text-primary)">
              {`bluebanquise_supervision_checks.${name}`}
            </span>
          </span>
        ))}
      </p>
    </Panel>
  );
}
