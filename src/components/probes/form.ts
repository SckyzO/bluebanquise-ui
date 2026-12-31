// What the form of "Add a probe" means for the site: which probe, on which hosts, what a failure
// would do to them, and the lines to add, or why there are none yet. It asks nothing.
import { ON_QUERY, PACK_SCRIPTS, type ProbeScript } from '../../data/checks';
import { countText } from '../../data/clusterSize';
import { joinNames } from '../../data/joinNames';
import type { Host, ProbeGroup } from '../../data/model';
import { fold } from '../../data/nodeset';
import { othersText } from '../../data/packTrial';
import {
  groupPiece,
  hostArgsError,
  probePiece,
  queryOfArgs,
  quoteArg,
  templateError,
  type InventoryPiece,
  type ProbeEntry,
} from '../../data/probeLines';
import {
  reachOf,
  reachText,
  setterTexts,
  settersOf,
  siteGroup,
  type Reach,
  type SiteGroup,
} from '../../data/probeTargets';
import { encodedLength, type Side } from '../../data/promql';
import { runsOverSsh } from '../../data/rules';
import type { ProbeQuery } from '../../data/trial';
import { parseNodeset } from '../../data/validate';
import { TYPED_COUNT_ABOVE } from '../actions/guards';
import type { LinesBlock } from './InventoryLines';
import type { Trial } from './useTrial';
import type { PendingGroup, Where } from './WhereFields';

/**
 * `pack`: a script of the pack. `query`: a Prometheus query, compared with a threshold. `script`: the
 * help to write a script, which is no probe until the site has it.
 */
export type Kind = 'pack' | 'query' | 'script';

/** The fields of a probe on a query, as typed. */
export type QueryForm = { name: string; query: string; side: Side; threshold: string };

export type Form = {
  kind: Kind;
  probe: string;
  args: string;
  onQuery: QueryForm;
  /** The name of the script to write. */
  script: string;
  where: Where;
  groups: string[];
  hosts: string;
  /** The new group's name once edited; null while it follows the probe. */
  name: string | null;
};

/** What the panel opens with. With `hosts`, it opens on "Some hosts". */
export type ProbeDraft = { probe: string; args: string; hosts: string[] | null };

/** What the site has given. `groups` is null when it does not give them. */
export type Site = {
  inventory: readonly Host[];
  names: ReadonlySet<string>;
  groups: readonly ProbeGroup[] | null;
  list: readonly SiteGroup[];
  slurmKnown: boolean;
  /** The host list has answered. */
  hostsKnown: boolean;
  /** Why nothing can be said of the hosts yet, or null. */
  waiting: string | null;
};

const NAME = /^[\w.-]+$/;
export const GROUP_REFUSED = 'Only letters, digits, _ - and . in the name of a group.';

export const acceptsGroup = (name: string, list: readonly SiteGroup[]): boolean =>
  NAME.test(name) || list.some((g) => g.name === name);

/** Why Ansible or the packs would not take a new group of this name, or null. */
function newGroupError(name: string, list: readonly SiteGroup[]): string | null {
  if (name === '') return null;
  if (!/^[A-Za-z_]\w*$/.test(name)) return 'Only letters, digits and _, and no digit first.';
  if (/^(fn|hw|os)_/.test(name)) {
    return 'The packs sort the hosts by fn_, hw_ and os_: take another start.';
  }
  // Ansible has these two everywhere.
  const taken = name === 'all' || name === 'ungrouped' || list.some((g) => g.name === name);
  return taken ? 'The site has a group of this name already.' : null;
}

/** How many of the unknown hosts an error names. */
const NAMED = 8;

/** The hosts of a node set, or why it is refused. `known` is null while the host list has not come. */
function hostsOf(
  text: string,
  known: ReadonlySet<string> | null
): { hosts: string[] } | { error: string | null } {
  // An empty field is not an error yet.
  if (text.trim() === '') return { error: null };
  const parsed = parseNodeset(text, () => null);
  if ('error' in parsed || known === null) return parsed;
  const unknown = parsed.hosts.filter((name) => !known.has(name));
  if (unknown.length === 0) return parsed;
  const more = unknown.length > NAMED ? ` and ${unknown.length - NAMED} more` : '';
  return { error: `Not in the inventory: ${fold(unknown.slice(0, NAMED))}${more}.` };
}

const countOf = (hosts: number) => (hosts === 1 ? '1 host' : `${countText(hosts)} hosts`);

const hostsHint = (count: number) =>
  `${countOf(count)}. Supervision sets probes on groups only, so the lines make a group for ${count === 1 ? 'it' : 'them'}.`;

export type FieldErrors = Record<
  'probe' | 'args' | 'name' | 'query' | 'threshold' | 'hosts' | 'newGroup',
  string | null
>;

const NAME_LENGTH = 40;
// Each question has the whole query in its address, with a lot of names: 8190 bytes in all for Apache.
const QUERY_LENGTH = 3000;

function probeNameError(name: string): string | null {
  if (!/^[a-z0-9_]*$/.test(name)) return 'Only lowercase letters, digits and _.';
  return name.length > NAME_LENGTH ? `${NAME_LENGTH} characters at most.` : null;
}

const queryError = (query: string): string | null =>
  templateError(query) ??
  (encodedLength(query) > QUERY_LENGTH ? 'Too long to ask Prometheus.' : null);

// As the script reads a number, without its exponents nor its words.
const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)$/;

const thresholdError = (text: string): string | null =>
  text === '' || NUMBER.test(text) ? null : 'A number, such as 95 or 0.5.';

/** A probe as the form gives it: `entry` null while a field is empty or refused. */
type Probe = {
  /** Its name in the inventory, empty while it has none. */
  key: string;
  entry: ProbeEntry | null;
  /** What the group made for some hosts is named after. */
  named: string;
  /** What to try, null while it cannot be, or for a probe that is no query. */
  query: ProbeQuery | null;
};

function readProbe(form: Form): Probe & { errors: Omit<FieldErrors, 'hosts' | 'newGroup'> } {
  const none = { probe: null, args: null, name: null, query: null, threshold: null };
  if (form.kind === 'script') return { key: '', entry: null, named: '', query: null, errors: none };
  if (form.kind === 'pack') {
    const [probe, args] = [form.probe, form.args.trim()];
    const errors = {
      ...none,
      probe:
        probe === '' || NAME.test(probe)
          ? null
          : 'Only letters, digits, _ - and . in the name of a script.',
      // A template first: the braces would be refused on the host too, for a lesser reason.
      args: templateError(args) ?? (runsOverSsh(probe) ? hostArgsError(args) : null),
    };
    const right = probe !== '' && errors.probe === null && errors.args === null;
    const entry = right ? { key: probe, args } : null;
    return { key: probe, entry, named: probe, query: null, errors };
  }
  const { name, side } = form.onQuery;
  const [query, threshold] = [form.onQuery.query.trim(), form.onQuery.threshold.trim()];
  const errors = {
    ...none,
    name: probeNameError(name),
    query: queryError(query),
    threshold: thresholdError(threshold),
  };
  const compares =
    query !== '' && errors.query === null && threshold !== '' && errors.threshold === null;
  const key = name === '' ? '' : `${ON_QUERY}@${name}`;
  const right = compares && name !== '' && errors.name === null;
  return {
    key,
    entry: right ? { key, args: `${quoteArg(query)} ${side} ${threshold}`, folded: true } : null,
    named: name,
    query: compares ? { query, side, threshold: Number(threshold) } : null,
    errors,
  };
}

/** A group the lines go to; `hosts` null for one that nobody knows. */
type Chosen = { name: string; hosts: string[] | null; block: SiteGroup['block'] };

export type Reading = {
  errors: FieldErrors;
  probe: Probe;
  chosen: Chosen[];
  /** Nobody knows the hosts of one of them. */
  someUnknown: boolean;
  /** The hosts of `chosen` that are known, each once. */
  reached: string[];
  /** What a failure would do to them; null while nothing can be said, or for no host. */
  reach: Reach | null;
  /** The hosts to try a query on: none while the hosts of a group are not known. */
  tried: string[];
  /** The probe and its place are filled in. */
  complete: boolean;
  newGroup: string;
  hostsHint: string | undefined;
  /** What the choice of the hosts means. */
  texts: string[];
  /** The arguments in `texts`. */
  setters: string[];
};

const NOBODY: string[] = [];

export function readForm(form: Form, site: Site): Reading {
  const { errors, ...probe } = readProbe(form);
  const { list, groups, inventory } = site;
  const newGroup =
    form.name ?? (probe.named === '' ? '' : `probes_${probe.named.replace(/[^A-Za-z0-9_]/g, '_')}`);
  const refusedGroup = newGroupError(newGroup, list);
  const picked = hostsOf(form.hosts, site.hostsKnown ? site.names : null);
  const onGroups = form.where === 'groups';

  let chosen: Chosen[];
  if (onGroups) {
    chosen = form.groups.map((group) => {
      const known = siteGroup(group, list, inventory);
      // The site's groups with a block are all in the list, once it gives them.
      return known ?? { name: group, hosts: null, block: groups === null ? null : 'none' };
    });
  } else {
    chosen = 'hosts' in picked ? [{ name: newGroup, hosts: picked.hosts, block: 'none' }] : [];
  }
  const someUnknown = chosen.some((c) => c.hosts === null);
  const reached = [...new Set(chosen.flatMap((c) => c.hosts ?? []))];
  const reach =
    site.waiting === null && reached.length > 0
      ? reachOf(reached, inventory, groups, site.slurmKnown)
      : null;
  return {
    errors: {
      ...errors,
      hosts: 'hosts' in picked ? null : picked.error,
      newGroup: refusedGroup,
    },
    probe,
    chosen,
    someUnknown,
    reached,
    reach,
    tried: reach === null || someUnknown ? NOBODY : reached,
    complete:
      probe.entry !== null &&
      chosen.length > 0 &&
      (onGroups || (newGroup !== '' && refusedGroup === null)),
    newGroup,
    hostsHint: 'hosts' in picked ? hostsHint(picked.hosts.length) : undefined,
    ...(site.waiting === null && chosen.length > 0
      ? describeChoice({ form, probe, chosen, reached, reach, groups })
      : { texts: [], setters: [] }),
  };
}

function describeChoice({
  form,
  probe,
  chosen,
  reached,
  reach,
  groups,
}: Pick<Reading, 'probe' | 'chosen' | 'reached' | 'reach'> & {
  form: Form;
  groups: Site['groups'];
}): Pick<Reading, 'texts' | 'setters'> {
  const several = chosen.length > 1;
  const texts: string[] = [];
  const sure = chosen.flatMap(({ name: group, hosts }) => (hosts === null ? [] : { group, hosts }));
  if (sure.length < chosen.length) {
    const unknown = chosen.flatMap((c) => (c.hosts === null ? c.name : []));
    texts.push(
      `BBUI does not know which hosts are in ${several ? joinNames(unknown) : 'this group'}, so it cannot say how many this probe would stop.`
    );
    // Not who sets the probe already: the lines of an unknown group may come after theirs.
    if (reach !== null) {
      const others = sure.length === 1 ? 'The other group' : 'The other groups';
      texts.push(`${others}: ${countOf(reached.length)}. ${reachText(reach)}`);
    }
    return { texts, setters: [] };
  }
  if (reach === null) {
    texts.push(chosen.length === 1 ? 'No host is in this group.' : 'No host is in these groups.');
    return { texts, setters: [] };
  }
  const placed = sure.map(({ group, hosts }) => {
    const at = groups?.findIndex((g) => g.name === group) ?? -1;
    return { group, hosts, at: at === -1 ? Infinity : at };
  });
  const others = settersOf(probe.key, placed, groups ?? []);
  const sets = setterTexts(others, probe.entry?.args ?? form.args.trim(), several);
  if (groups === null && probe.key !== '') {
    sets.push('BBUI cannot see whether another group sets this probe already.');
  }
  if (form.where === 'groups')
    texts.push(`${countOf(reached.length)}. ${reachText(reach)}`, ...sets);
  else texts.push(...sets, reachText(reach));
  return { texts, setters: others.map((s) => s.args) };
}

/** How many hosts a probe of the pack is tried on, unless the reader says others. */
const TRIED_FIRST = 4;

/**
 * The hosts to try a probe of the pack on: `typed`, or the first ones of the choice while it is null.
 * They are among the hosts chosen, once BBUI knows them all.
 */
export function readTried(
  typed: string | null,
  { tried, reached }: Reading,
  names: ReadonlySet<string> | null
): { text: string; hosts: string[]; error: string | null } {
  const text = typed ?? fold(reached.slice(0, TRIED_FIRST));
  const picked = hostsOf(text, names);
  const refused = (error: string | null) => ({ text, hosts: NOBODY, error });
  if ('error' in picked) return refused(picked.error);
  const { hosts } = picked;
  if (hosts.length > TYPED_COUNT_ABOVE) {
    return refused(`${countText(hosts.length)} hosts: ${TYPED_COUNT_ABOVE} at most.`);
  }
  const chosen = new Set(tried);
  const others = hosts.filter((name) => tried.length > 0 && !chosen.has(name));
  return others.length > 0
    ? refused(`Not in step 2: ${fold(others)}.`)
    : { text, hosts, error: null };
}

/** The form that a draft opens on: a probe on a query goes to the fields of a query. */
export function formOf(draft: Partial<ProbeDraft> | undefined): Form {
  const { probe = '', args = '', hosts = null } = draft ?? {};
  const [script, name = ''] = probe.split('@');
  const isQuery = script === ON_QUERY;
  const query = isQuery ? queryOfArgs(args) : null;
  return {
    kind: isQuery ? 'query' : 'pack',
    onQuery: {
      name,
      query: query?.query ?? '',
      side: query?.side ?? 'above',
      threshold: query === null ? '' : String(query.threshold),
    },
    script: 'ssh_check_site_health',
    // The panel names a script, and not a second probe of it.
    probe: isQuery ? '' : script!,
    args: isQuery ? '' : args,
    where: hosts === null ? 'groups' : 'hosts',
    groups: [],
    hosts: fold(hosts ?? []),
    name: null,
  };
}

/** Why there is nothing to try yet, when `tried` or the query is missing. */
export function untriedText(form: Form, reading: Reading, waiting: string | null): string {
  const { errors, probe, chosen } = reading;
  const place = form.where === 'hosts' ? errors.hosts : null;
  if ([errors.query, errors.threshold, place].some((e) => e !== null)) {
    return 'Correct what is refused in steps 1 and 2 to try it.';
  }
  if (probe.query === null || chosen.length === 0) {
    return 'Fill in the query, its threshold and where it goes to try it.';
  }
  if (waiting !== null) return waiting;
  const unknown = chosen.flatMap((c) => (c.hosts === null ? c.name : []));
  return unknown.length > 0
    ? `Nothing to try it on: BBUI does not know which hosts are in ${joinNames(unknown)}.`
    : `Nothing to try it on: no host is in ${chosen.length === 1 ? 'this group' : 'these groups'}.`;
}

/** Whether the site has the script that asks Prometheus, by its list of scripts. */
export type OnQuery = 'yes' | 'no' | 'asking' | 'unread';

/** Why there are no lines yet, but for the count; null when there are. */
function heldBy(
  { form, reading, waiting }: { form: Form; reading: Reading; waiting: string | null },
  { pending, trial, onQuery }: { pending: PendingGroup | null; trial: Trial; onQuery: OnQuery }
): string | null {
  const isQuery = form.kind === 'query';
  // It does not wait for the form: nothing typed there would bring the lines.
  if (isQuery && onQuery === 'no') {
    return "This site's Supervision has no probe on a Prometheus query yet.";
  }
  if (isQuery && onQuery === 'unread') {
    return "BBUI cannot see whether this site's Supervision has a probe on a Prometheus query.";
  }
  if (pending !== null) {
    return pending.refused
      ? 'Correct the groups to see the lines.'
      : `Press Enter to add ${pending.text}, or clear the field, to see the lines.`;
  }
  const { complete, probe } = reading;
  if (!complete) return 'Fill in the probe and where it goes to see the lines.';
  const bare = !isQuery && probe.entry?.args === '';
  if (bare && PACK_SCRIPTS.some((s) => s.needsArgs && s.name === probe.key)) {
    return 'This probe fails on every host without its arguments.';
  }
  if (waiting !== null) return waiting;
  if (trial.state === 'asking' || trial.state === 'failed') {
    return 'The lines come once the query has been tried.';
  }
  if (trial.state === 'refused') return 'Correct the query to see the lines.';
  return null;
}

export type Lines = {
  held: string | null;
  /** The number to type to see the lines, and why; null when none is asked. */
  count: { of: number; hint: string } | null;
  ready: boolean;
  /** The lines of each group, in the order chosen; none until `ready`. */
  pieces: InventoryPiece[];
  blocks: LinesBlock[];
};

/**
 * The lines. `failing` is how many hosts the trial says would fail, null when nothing was tried.
 * `leftOut` is how many hosts were not tried when every one that was checked fails, 0 otherwise: the
 * probe may then stop them all.
 */
export function readLines(
  form: Form,
  reading: Reading,
  given: {
    waiting: string | null;
    pending: PendingGroup | null;
    trial: Trial;
    onQuery: OnQuery;
    failing: number | null;
    leftOut: number;
    /** The count of hosts, as typed. */
    typed: string;
  }
): Lines {
  const { reached, chosen, someUnknown, probe, newGroup } = reading;
  const { waiting, failing, leftOut, typed } = given;
  const held = heldBy({ form, reading, waiting }, given);
  const of = failing === null || leftOut > 0 ? reached.length : failing;
  let hint = `Asked when more than ${TYPED_COUNT_ABOVE} hosts would be stopped, as for every action.`;
  if (failing === null) hint = `Asked because nothing was tried on these ${countText(of)} hosts.`;
  else if (leftOut > 0) {
    const others = someUnknown
      ? `At least ${countText(leftOut)} ${leftOut === 1 ? 'other was' : 'others were'} not tried.`
      : othersText(leftOut);
    hint = `Asked because every host checked fails. ${others}`;
  }
  const count = held === null && of > TYPED_COUNT_ABOVE ? { of, hint } : null;
  const ready = held === null && (count === null || typed.trim() === String(count.of));
  const { entry } = probe;
  const pieces =
    ready && entry !== null ? chosen.map((c) => probePiece(entry, c.name, c.block)) : [];
  const blocks: LinesBlock[] = pieces.map((piece, i) => ({
    name: chosen[i]!.name,
    piece,
    copyable: chosen.length > 1,
  }));
  if (ready && form.where === 'hosts') {
    const piece = groupPiece(newGroup, reached);
    blocks.unshift({ name: piece.file, piece, copyable: true });
  }
  return { held, count, ready, pieces, blocks };
}

/** The scripts to list: the site's, or those of the pack when it does not give them. */
export const listedScripts = (scripts: readonly ProbeScript[] | null): readonly ProbeScript[] =>
  (scripts ?? PACK_SCRIPTS).filter((s) => s.name !== ON_QUERY);
