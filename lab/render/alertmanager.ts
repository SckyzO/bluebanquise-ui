export const LAB_WEBHOOK = 'http://site:8081/lab/api/alertmanager';

export const LAB_RECEIVER = {
  name: 'lab-webhook',
  webhook_configs: [{ url: LAB_WEBHOOK, send_resolved: true }],
};

/** One scrape plus one evaluation, so that a rack's alerts land in one notification. */
export const LAB_ROUTE = { receiver: 'lab-webhook', group_wait: '45s', group_interval: '1m' };

/** A demo host down mutes its error, its IPMI alert and its BMC alert, as the browser's does. */
export const LAB_INHIBIT = {
  source_matchers: ['alertname="DemoHostDown"', 'host=~".+"'],
  target_matchers: ['alertname=~"BlueBanquiseHostError|IpmiExporterDown|DemoBMCDown"'],
  equal: ['host'],
};

/** The reference's Alertmanager configuration with the lab's receiver, timings and inhibition. */
export function renderAlertmanager(raw: Record<string, unknown>): Record<string, unknown> {
  const config = structuredClone(raw);
  const route = (config.route ?? {}) as Record<string, unknown>;
  const inhibit = (config.inhibit_rules ?? []) as unknown[];
  return {
    ...config,
    route: { ...route, ...LAB_ROUTE },
    receivers: [structuredClone(LAB_RECEIVER)],
    inhibit_rules: [...inhibit, structuredClone(LAB_INHIBIT)],
  };
}
