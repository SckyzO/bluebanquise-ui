// What Alertmanager's webhook sent the lab, kept for the control API: the last `max`, newest first.

export type Notifications = {
  add(body: unknown, at: number): void;
  list(): { received_at: number; notification: unknown }[];
};

export function createNotifications(max = 100): Notifications {
  const kept: { received_at: number; notification: unknown }[] = [];
  return {
    add(body, at) {
      kept.unshift({ received_at: at, notification: body });
      if (kept.length > max) kept.length = max;
    },
    list: () => [...kept],
  };
}
