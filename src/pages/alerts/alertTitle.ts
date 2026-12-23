import type { Alert } from '../../data/model';
import { hostLabelOf, type HostRules } from '../../data/hostOf';

/**
 * "NodeDown on c017", or "LustreOSTSpaceLow on all hosts" for an alert that names no machine. The
 * name alone when it names one all the same: it is outside the inventory, or only measures.
 */
export function alertTitle(alert: Alert, rules: HostRules): string {
  if (alert.host !== null) return `${alert.name} on ${alert.host}`;
  return hostLabelOf(alert.labels, rules) === null ? `${alert.name} on all hosts` : alert.name;
}
