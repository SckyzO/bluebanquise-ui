// The alert rules of Prometheus.
import { matches, type AlertMatcher } from '../matchers';
import type { AlertRule, RuleCondition } from '../model';
import type { PromAlertingRule, PromRulesResponse } from '../wire';
import { severityOf } from './alerts';

// What `conditionOf` looks at, the rest is skipped: a quoted string, which can hold anything, a
// bracket, a comparison and a word.
const TOKEN = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`[^`]*`|[([{}\])]|[=!<>]=|[<>]|[\w:]+/g;
const COMPARISONS = ['<', '<=', '>', '>=', '==', '!='] as const;
const PLAIN_NUMBER = /^-?\d+(\.\d+)?(e[+-]?\d+)?$/;

/**
 * The query split in two when it has the simple form `<left side> <comparison> <number>`, with one
 * comparison outside all brackets and no `and`, `or`, `unless` or `bool` there. Else null: BBUI
 * does not evaluate PromQL.
 */
export function conditionOf(query: string): RuleCondition | null {
  let depth = 0;
  let found: { op: RuleCondition['op']; index: number } | null = null;
  for (const { 0: token, index } of query.matchAll(TOKEN)) {
    if ('([{'.includes(token)) depth += 1;
    else if (')]}'.includes(token)) depth -= 1;
    else if (depth > 0) continue;
    // Keywords are case-insensitive in PromQL.
    else if (['and', 'or', 'unless', 'bool'].includes(token.toLowerCase())) return null;
    else {
      const op = COMPARISONS.find((c) => c === token);
      if (op === undefined) continue;
      if (found !== null) return null;
      found = { op, index };
    }
  }
  if (found === null) return null;
  const { op, index } = found;
  const right = query.slice(index + op.length).trim();
  if (!PLAIN_NUMBER.test(right)) return null;
  return { measure: query.slice(0, index).trim(), op, value: Number(right) };
}

/**
 * Whether the site ignores every alert of a rule. An alert also has the labels of its series, and
 * those the rule writes with a template: a matcher on one of them proves nothing here.
 */
function isIgnored({ name, labels }: PromAlertingRule, ignore: AlertMatcher[] | null): boolean {
  const known: Record<string, string> = { ...labels, alertname: name };
  const isKnown = (label: string) => Object.hasOwn(known, label) && !known[label].includes('{{');
  return ignore !== null && ignore.every((m) => isKnown(m.name)) && matches(ignore, known);
}

/**
 * The alert rules of `GET /api/v1/rules`, one for each rule. Those whose alerts the site ignores
 * stay, flagged.
 */
export function fromRules(r: PromRulesResponse, ignore: AlertMatcher[] | null = null): AlertRule[] {
  return r.data.groups
    .flatMap((group) => group.rules)
    .filter((rule) => rule.type === 'alerting')
    .map((rule) => ({
      name: rule.name,
      severity: severityOf(rule.labels),
      query: rule.query,
      forMs: rule.duration * 1000,
      keepFiringMs: (rule.keepFiringFor ?? 0) * 1000,
      evaluated: rule.health !== 'unknown',
      // Never empty: a test of its truth must not take the rule for a healthy one.
      error: rule.health === 'err' ? rule.lastError || 'Prometheus gave no reason' : null,
      condition: conditionOf(rule.query),
      ignored: isIgnored(rule, ignore),
    }));
}
