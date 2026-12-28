// Prometheus label matchers, as config.json writes them: which alert the site's configuration means.
// The grammar is the inside of a selector's braces, with values in double quotes.

export type AlertMatcher = { name: string; op: '=' | '!=' | '=~' | '!~'; value: string };

// One matcher, up to the comma after it or the end. A value holds no bare quote, backslash or line
// feed, and the three escapes of a label value.
const MATCHER =
  /\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*(=~|!~|!=|=)\s*"((?:[^"\\\n]|\\[\\"n])*)"\s*(?:,\s*|$)/y;

const unescaped = (text: string) =>
  text.replace(/\\(.)/g, (_, char: string) => (char === 'n' ? '\n' : char));
const escaped = (value: string) => value.replace(/[\\"]/g, '\\$&').replace(/\n/g, '\\n');

/**
 * The regex of a value, or null when it is not one. It holds the whole of a label, line feeds too.
 * With `u`, the browser refuses the RE2 syntax it would otherwise read as something else:
 * `[[:alpha:]]`, `\A`, `\pL`.
 */
function regexOf(value: string): RegExp | null {
  try {
    // Alone first: `x)|(?:y` compiles only inside the group that anchors it.
    new RegExp(value, 'su');
    return new RegExp(`^(?:${value})$`, 'su');
  } catch {
    return null;
  }
}

/**
 * The matchers of a text, its regexes left as they are: for a server that reads them itself. Null
 * when it does not parse, or is empty.
 */
export function readMatchers(text: string): AlertMatcher[] | null {
  const matchers: AlertMatcher[] = [];
  let at = 0;
  while (at < text.length) {
    MATCHER.lastIndex = at;
    const found = MATCHER.exec(text);
    if (found === null) return null;
    const [whole, name, op, written] = found;
    matchers.push({ name, op: op as AlertMatcher['op'], value: unescaped(written) });
    at += whole.length;
  }
  return matchers.length === 0 ? null : matchers;
}

/**
 * `alertname="NodeDown", job=~".+_node"`: null when it does not parse, or is empty, or has a regex
 * that `matches` cannot read.
 */
export function parseMatchers(text: string): AlertMatcher[] | null {
  const matchers = readMatchers(text);
  const isReadable = ({ op, value }: AlertMatcher) =>
    op === '=' || op === '!=' || regexOf(value) !== null;
  return matchers?.every(isReadable) ? matchers : null;
}

/** The text `parseMatchers` reads back as the same matchers. */
export const formatMatchers = (matchers: readonly AlertMatcher[]): string =>
  matchers.map(({ name, op, value }) => `${name}${op}"${escaped(value)}"`).join(', ');

/** Every matcher holds, anchored as in Prometheus. A missing label reads as empty. */
export function matches(
  matchers: readonly AlertMatcher[],
  labels: Record<string, string>
): boolean {
  return matchers.every(({ name, op, value }) => {
    const label = Object.hasOwn(labels, name) ? labels[name] : '';
    switch (op) {
      case '=':
        return label === value;
      case '!=':
        return label !== value;
      case '=~':
        return regexOf(value)?.test(label) === true;
      case '!~':
        return regexOf(value)?.test(label) === false;
    }
  });
}

/** The one name these matchers hold, or null when they hold several or none by name. */
export function alertNameOf(matchers: readonly AlertMatcher[]): string | null {
  const [first, ...others] = matchers.filter((m) => m.name === 'alertname');
  if (first === undefined || others.length > 0 || first.value === '') return null;
  // A regex of letters, digits and underscores matches itself alone.
  const oneName = first.op === '=' || (first.op === '=~' && /^\w+$/.test(first.value));
  return oneName ? first.value : null;
}
