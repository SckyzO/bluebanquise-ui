import { describe, expect, it } from 'vitest';
import { alertNameOf, formatMatchers, matches, parseMatchers, type AlertMatcher } from './matchers';

const parsed = (text: string): AlertMatcher[] => {
  const matchers = parseMatchers(text);
  if (matchers === null) throw new Error(`does not parse: ${text}`);
  return matchers;
};
const holds = (text: string, labels: Record<string, string>) => matches(parsed(text), labels);

describe('parseMatchers', () => {
  it('reads two matchers', () => {
    expect(
      parseMatchers('alertname=~"HostInstanceDown|DemoHostDown", job=~".+_node_exporter"')
    ).toEqual([
      { name: 'alertname', op: '=~', value: 'HostInstanceDown|DemoHostDown' },
      { name: 'job', op: '=~', value: '.+_node_exporter' },
    ]);
  });

  it.each<[string, string, AlertMatcher[]]>([
    ['=', 'a="x"', [{ name: 'a', op: '=', value: 'x' }]],
    ['!=', 'a!="x"', [{ name: 'a', op: '!=', value: 'x' }]],
    ['=~', 'a=~"x"', [{ name: 'a', op: '=~', value: 'x' }]],
    ['!~', 'a!~"x"', [{ name: 'a', op: '!~', value: 'x' }]],
    ['an escaped quote', String.raw`a="x\"y"`, [{ name: 'a', op: '=', value: 'x"y' }]],
    ['an escaped backslash', String.raw`a=~"x\\.y"`, [{ name: 'a', op: '=~', value: 'x\\.y' }]],
    ['a backslash before n', String.raw`a="x\\n"`, [{ name: 'a', op: '=', value: 'x\\n' }]],
    ['a line feed', String.raw`a="x\ny"`, [{ name: 'a', op: '=', value: 'x\ny' }]],
    [
      'a comma and an equals sign in a value',
      'a="x,y=z",b="t"',
      [
        { name: 'a', op: '=', value: 'x,y=z' },
        { name: 'b', op: '=', value: 't' },
      ],
    ],
    [
      'spaces around every part',
      '  a = "x" ,\n b !~ " y "  ',
      [
        { name: 'a', op: '=', value: 'x' },
        { name: 'b', op: '!~', value: ' y ' },
      ],
    ],
    ['a trailing comma', 'a="x", ', [{ name: 'a', op: '=', value: 'x' }]],
    ['an empty value', 'a=""', [{ name: 'a', op: '=', value: '' }]],
  ])('reads %s', (_name, text, matchers) => {
    expect(parseMatchers(text)).toEqual(matchers);
  });

  it.each([
    ['a name alone', 'alertname'],
    ['a value left open', 'alertname="x'],
    ['a value closed by an escaped quote', String.raw`a="x\"`],
    ['a name that starts with a digit', '1a="x"'],
    ['a regex that does not compile', 'a=~"("'],
    ['a regex that compiles only once it is anchored', 'a=~"x)|(?:y"'],
    ['a value with no quotes', 'a=x'],
    ['single quotes', "a='x'"],
    ['an operator Prometheus does not have', 'a=="x"'],
    ['an escape a label value does not have', String.raw`a=~"x\.y"`],
    ['a line feed as it is in a value', 'a="x\ny"'],
    ['no comma between two matchers', 'a="x" b="y"'],
    ['two commas', 'a="x",,b="y"'],
    ['a comma first', ',a="x"'],
    ['a comma alone', ','],
    ['braces', '{a="x"}'],
    ['the empty string', ''],
    ['spaces', '  '],
  ])('refuses %s', (_name, text) => {
    expect(parseMatchers(text)).toBeNull();
  });
});

// Values as a label value writes them: each backslash twice.
describe('a regex that Prometheus and the browser do not read the same', () => {
  it.each([
    'a=~"[[:alpha:]]+"',
    'a=~"[^[:space:]]+"',
    String.raw`a=~"\\Ax\\z"`,
    String.raw`a!~"\\pL+"`,
    'a=~"(?i)nodedown"',
  ])('refuses %s', (text) => {
    expect(parseMatchers(text)).toBeNull();
  });

  it.each([
    'a=~"HostInstanceDown|DemoHostDown"',
    'a=~".+_node_exporter"',
    String.raw`a=~"a\\.b"`,
    String.raw`a=~"[\\w-]+"`,
    'a!~"x{2,3}"',
  ])('takes %s, and writes it back as it was', (text) => {
    expect(formatMatchers(parsed(text))).toBe(text);
  });

  it('the pattern of = is no regex: any text goes', () => {
    expect(holds('a="[[:alpha:]]+"', { a: '[[:alpha:]]+' })).toBe(true);
  });
});

describe('formatMatchers', () => {
  it('writes one text for the matchers, with the spaces of the examples', () => {
    expect(formatMatchers(parsed('alertname=~"A|B",job!="x",'))).toBe('alertname=~"A|B", job!="x"');
  });

  it.each([
    String.raw`a="x\"y"`,
    String.raw`a=~"x\\.y"`,
    String.raw`a="x\\\"y\\"`,
    String.raw`a="x\ny\\n"`,
    'a="x,y", b!~""',
  ])('writes %s back as it was', (text) => {
    expect(formatMatchers(parsed(text))).toBe(text);
  });
});

describe('matches', () => {
  it.each([
    ['a="x"', { a: 'x' }, true],
    ['a="x"', { a: 'xy' }, false],
    ['a!="x"', { a: 'y' }, true],
    ['a!="x"', { a: 'x' }, false],
    ['a=~"x|y"', { a: 'y' }, true],
    ['a=~"x|y"', { a: 'z' }, false],
    ['a!~"x|y"', { a: 'z' }, true],
    ['a!~"x|y"', { a: 'x' }, false],
  ])('%s on %o: %s', (text, labels, expected) => {
    expect(holds(text, labels)).toBe(expected);
  });

  it('a regex holds the whole value, each side of an alternation too', () => {
    expect(holds('a=~"Node"', { a: 'NodeDown' })).toBe(false);
    expect(holds('a=~"Down"', { a: 'NodeDown' })).toBe(false);
    expect(holds('a=~"Node|Host"', { a: 'NodeDown' })).toBe(false);
    expect(holds('a=~"Node|Host"', { a: 'MyHost' })).toBe(false);
    expect(holds('a!~"Node|Host"', { a: 'NodeDown' })).toBe(true);
    expect(holds('a=~"Node.*"', { a: 'NodeDown' })).toBe(true);
  });

  it('a label the alert lacks reads as empty', () => {
    expect(holds('x=""', { a: '1' })).toBe(true);
    expect(holds('x!=""', { a: '1' })).toBe(false);
    expect(holds('x=~".+"', { a: '1' })).toBe(false);
    expect(holds('x=~".*"', { a: '1' })).toBe(true);
    // Not what every object has under that name.
    expect(holds('constructor=""', { a: '1' })).toBe(true);
  });

  it('every matcher has to hold', () => {
    const both = 'alertname="Down", job=~".+_node"';
    expect(holds(both, { alertname: 'Down', job: 'hpc_node' })).toBe(true);
    expect(holds(both, { alertname: 'Down', job: 'ipmi' })).toBe(false);
    expect(holds(both, { alertname: 'Up', job: 'hpc_node' })).toBe(false);
  });
});

describe('alertNameOf', () => {
  it.each([
    ['alertname="NodeDown"', 'NodeDown'],
    ['job="node", alertname="NodeDown"', 'NodeDown'],
    // A regex of letters, digits and underscores matches itself alone.
    ['alertname=~"HostInstanceDown"', 'HostInstanceDown'],
    ['alertname=~"HostInstanceDown|DemoHostDown"', null],
    ['alertname=~"Node.*"', null],
    ['alertname!="NodeDown"', null],
    ['alertname!~"NodeDown"', null],
    ['alertname=""', null],
    ['alertname=~""', null],
    ['alertname="NodeDown", alertname!="HostDown"', null],
    ['job="node"', null],
  ])('%s: %s', (text, name) => {
    expect(alertNameOf(parsed(text))).toBe(name);
  });
});
