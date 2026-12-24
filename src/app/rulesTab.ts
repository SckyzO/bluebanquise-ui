/** The tab of Alerts that lists the alert rules, as `?tab=` names it. */
export const RULES_TAB = 'rules';

/** What it keeps in the address: its chip, and its search. */
export const RULES_KEYS = ['rule', 'q'] as const;
export type RulesFilter = Partial<Record<(typeof RULES_KEYS)[number], string>>;

export const onRulesTab = (params: URLSearchParams) => params.get('tab') === RULES_TAB;

/** The parameters of the tab with a filter; an empty value is left out. */
export function rulesParams(filter: RulesFilter): URLSearchParams {
  const params = new URLSearchParams({ tab: RULES_TAB });
  for (const key of RULES_KEYS) if (filter[key]) params.set(key, filter[key]);
  return params;
}
