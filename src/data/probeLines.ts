// The inventory lines of a Supervision probe. A site pastes them by hand, so they never set twice
// what it already has: of two equal keys, YAML keeps one and the other is gone.
import { joinNames } from './joinNames';
import type { ProbeGroup } from './model';
import type { ProbeQuery } from './trial';

/**
 * A probe as the inventory writes it; empty `args` for no argument. `folded` puts them on a line of
 * their own, as they are: a query with quotes is easier to read there.
 */
export type ProbeEntry = { key: string; args: string; folded?: boolean };

/** A block of lines to show, and the part of it to copy. */
export type InventoryPiece = {
  file: string;
  code: string;
  /** The lines to add, counted from 1, both ends in; null when all of them are new. */
  marked: [first: number, last: number] | null;
  /** What `Copy the lines` gives: the lines to add, indented, with a last line break. */
  copy: string;
  note: string | null;
};

const PROBES_FILE = 'group_vars/all/bluebanquise_supervision.yml';
const VARIABLE = 'bluebanquise_supervision_checks:';

// The probe and the group are typed by hand. YAML 1.1, which Ansible reads, takes these words for
// a boolean or a null.
const PLAIN_KEY = /^[A-Za-z_][\w.@-]*$/;
const YAML_WORD = /^(y|n|yes|no|on|off|true|false|null)$/i;

// JSON.stringify leaves DEL, the C1 controls and the Unicode line breaks as they are: PyYAML
// refuses the file, or reads another value.
const quoted = (text: string): string =>
  JSON.stringify(text).replace(
    /[\u007f-\u009f\u2028\u2029]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`
  );

const yamlKey = (text: string): string =>
  PLAIN_KEY.test(text) && !YAML_WORD.test(text) ? text : quoted(text);

// What a folded value cannot hold as it is: PyYAML refuses it, or takes it for a line break.
const UNPRINTABLE = /[\p{Cc}\p{Cs}\u2028\u2029\ufeff\ufffe\uffff]/u;

// Quoted when it is not folded: 85 or true written bare would not be read back as text.
function probeLines({ key, args, folded = false }: ProbeEntry): string[] {
  const start = `      ${yamlKey(key)}:`;
  if (args === '') return [start];
  // Spaces at an end would be lost, or read as the indentation.
  const folds = folded && args === args.trim() && !UNPRINTABLE.test(args);
  return folds ? [`${start} >-`, `        ${args}`] : [`${start} ${quoted(args)}`];
}

/** The text as one argument of a probe: the pack splits them with Python's `shlex.split`. */
export const quoteArg = (text: string): string => `'${text.replaceAll("'", `'"'"'`)}'`;

// A query as `quoteArg` writes it, the side, then a number.
const QUERY_ARGS = /^'((?:[^']|'"'"')+)' (above|below) ([+-]?(?:\d+\.?\d*|\.\d+))$/;

/** The arguments of a probe on a query, read back; null for others than those that BBUI writes. */
export function queryOfArgs(args: string): ProbeQuery | null {
  const [, query, side, threshold] = QUERY_ARGS.exec(args.trim()) ?? [];
  return query === undefined
    ? null
    : {
        query: query.replaceAll(`'"'"'`, "'"),
        side: side === 'above' ? 'above' : 'below',
        threshold: Number(threshold),
      };
}

const groupLines = (entry: ProbeEntry, group: string): string[] => [
  `  ${yamlKey(group)}:`,
  '    probes:',
  ...probeLines(entry),
];

/** `block` is what the group sets today, 'none' when it has no block, null when BBUI cannot know. */
export function probePiece(
  entry: ProbeEntry,
  group: string,
  block: ProbeGroup | 'none' | null
): InventoryPiece {
  const lines = [VARIABLE, ...groupLines(entry, group)];
  let first = lines.length - probeLines(entry).length + 1;
  let note: string | null = null;
  if (block === 'none') {
    // The order of the groups decides which one wins.
    lines.splice(1, 0, '  # … after every other group');
    first = 3;
  } else if (block === null) {
    // The same for every group. Of two variables, YAML keeps the last: the first one's probes go.
    note = `If the group has this probe already, replace its line. If its block has no probes: line, add that line too. If it has no block, add the line with its name as well, after every other group. Never add a second ${VARIABLE} line.`;
  } else if (block.probes.length === 0) {
    first -= 1;
    // A site may have written `probes: {}`: of two such keys, one would be lost.
    note = `If ${group} has an empty probes: line, replace it.`;
  } else {
    const had = block.probes.find((p) => p.id === entry.key);
    if (had) {
      const what = had.args === '' ? ', with no arguments' : `: ${had.args}`;
      note = `This replaces the line ${group} has${what}.`;
    }
  }
  return {
    file: PROBES_FILE,
    code: lines.join('\n'),
    marked: [first, lines.length],
    copy: `${lines.slice(first - 1).join('\n')}\n`,
    note,
  };
}

/** What `Copy the whole block` gives: the variable, with the same probe in each group. */
export function wholeBlock(entry: ProbeEntry, groups: readonly string[]): string {
  return `${[VARIABLE, ...groups.flatMap((group) => groupLines(entry, group))].join('\n')}\n`;
}

/** The group made for some hosts, in `cluster/groups/<name>`. */
export function groupPiece(name: string, hosts: string[]): InventoryPiece {
  const code = [`[${name}]`, ...ansibleRanges(hosts)].join('\n');
  return { file: `cluster/groups/${name}`, code, marked: null, copy: `${code}\n`, note: null };
}

type Run = { prefix: string; suffix: string; first: string; last: string };

// Ansible pads a range whose first number starts with a zero, and then wants both ends as wide.
const padded = (digits: string): boolean => digits.length > 1 && digits.startsWith('0');

// Numbers alone are not joined: `[7:8]` on its own line is the header of a section.
const extendsRun = (run: Run, next: Run): boolean =>
  (next.prefix !== '' || next.suffix !== '') &&
  run.prefix === next.prefix &&
  run.suffix === next.suffix &&
  Number.isSafeInteger(Number(next.first)) &&
  Number(next.first) === Number(run.last) + 1 &&
  (run.first.length === next.first.length || (!padded(run.first) && !padded(next.first)));

/** Host names as Ansible's ranges, `io[07:08]`, one for each run of numbers, in the order given. */
export function ansibleRanges(hosts: string[]): string[] {
  const runs: (Run | string)[] = [];
  for (const host of new Set(hosts)) {
    // The last number of the name: c001.cluster counts on 001.
    const parts = /^(.*\D)?(\d+)(\D*)$/.exec(host);
    if (!parts) {
      runs.push(host);
      continue;
    }
    const [, prefix = '', digits, suffix] = parts;
    const next: Run = { prefix, suffix, first: digits, last: digits };
    const run = runs.at(-1);
    if (typeof run === 'object' && extendsRun(run, next)) run.last = digits;
    else runs.push(next);
  }
  return runs.map((run) => {
    if (typeof run === 'string') return run;
    const { prefix, suffix, first, last } = run;
    return prefix + (first === last ? first : `[${first}:${last}]`) + suffix;
  });
}

/** Why an argument of a probe that runs on the host is refused, or null. */
export function hostArgsError(args: string): string | null {
  return /^[A-Za-z0-9 /.,:@+\-_=%]*$/.test(args)
    ? null
    : 'Only letters, digits and / . , : @ + - _ = %.';
}

/** Why Ansible would not take this text as it is, or null. */
export function templateError(text: string): string | null {
  return /\{[{%#]/.test(text) ? 'Ansible would read this as a template.' : null;
}

/**
 * How to undo it. `replaced`: the lines this one takes the place of. `added`: some lines are new, null
 * when BBUI cannot see what the groups set, so that a line may have been replaced.
 */
export function takeBackText({
  replaced,
  added,
  newGroup,
}: {
  replaced: readonly { group: string; args: string }[];
  added: boolean | null;
  newGroup: boolean;
}): string {
  let how: string;
  if (added === null) {
    how = 'remove these lines, or put back the line you replaced,';
  } else if (replaced.length === 0) {
    how = 'remove these lines';
  } else if (replaced.length === 1 && !added) {
    const [{ args }] = replaced;
    how = args === '' ? 'take the arguments out again' : `put ${args} back`;
  } else {
    // "back" goes with the first one: "put / 90 back in fn_a and / 95 in fn_b".
    const lines = replaced.map(
      ({ group, args }, i) =>
        `${args === '' ? 'no arguments' : args}${i === 0 ? ' back' : ''} in ${group}`
    );
    how = `put ${joinNames(lines)},${added ? ' remove the other lines,' : ''}`;
  }
  const text = `To take it back: ${how} and apply the role again. The hosts it stopped keep their error and their drain, until you acknowledge and resume them.`;
  return newGroup ? `${text} Remove the group from cluster/groups too.` : text;
}
