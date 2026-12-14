import { expect, test } from '@playwright/test';

test("an admin's Grafana link reaches the Open in Grafana toast", async ({ page }) => {
  await page.goto('/settings?tab=configuration');
  // The role lives in memory and is operator on every load: switch from the user menu.
  await page.getByRole('button', { name: 'jdoe' }).click();
  await page.getByRole('menuitem', { name: /^Admin:/ }).click();

  await page.getByRole('textbox', { name: 'Grafana' }).fill('http://grafana.example:3000/d/x/node');

  // The override is saved in the browser; a load resets the role to operator, enough for the host page.
  await page.goto('/hosts/c017');
  await page.getByRole('button', { name: 'Open in Grafana' }).click();
  await expect(
    page.getByText('Would open http://grafana.example:3000/d/x/node?var-host=c017')
  ).toBeVisible();
});

// The runner reaches the dev server over plain HTTP on a container host name, which is not a secure
// context, and notifications exist only in one. Chromium counts `localhost` as secure, so the page
// is opened there, and the name is mapped to the dev server's container.
const server = new URL(process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost');
test.use({
  baseURL: `http://localhost:${server.port}`,
  launchOptions: { args: [`--host-resolver-rules=MAP localhost ${server.hostname}`] },
});

test('the rack scenario gives one notification in a hidden tab', async ({ page, context }) => {
  // The burst window is 10 s of real time, after the last step.
  test.setTimeout(60_000);
  await context.grantPermissions(['notifications'], { origin: `http://localhost:${server.port}` });
  await page.addInitScript(() => {
    const made: string[] = [];
    (window as unknown as { __notified: string[] }).__notified = made;
    const Real = window.Notification;
    // A Proxy rather than a subclass, which would break the static `permission`. Headless Chromium
    // reads that as 'denied' even once granted (`permissions.query` says granted), so it is
    // answered here.
    window.Notification = new Proxy(Real, {
      construct(target, args: [string, NotificationOptions?]) {
        made.push(args[0]);
        return Reflect.construct(target, args);
      },
      get: (target, key) =>
        key === 'permission' ? 'granted' : (Reflect.get(target, key, target) as unknown),
    });
    Object.defineProperty(document, 'visibilityState', { get: () => 'hidden' });
  });

  await page.goto('/settings');
  await page.getByRole('switch', { name: /^Browser notifications/ }).click();
  await expect(page.getByRole('switch', { name: /^Browser notifications/ })).toBeChecked();

  await page.keyboard.press('Shift+D');
  await page.getByRole('button', { name: 'Rack r05 power loss' }).click();
  const steps = page.getByRole('list', { name: 'Steps' }).getByRole('listitem');
  const total = await steps.count();
  const next = page.getByRole('button', { name: /^(Start|Next step)$/ });
  for (let i = 0; i < total; i++) {
    await next.click();
    await expect(steps.nth(i)).toHaveAttribute('aria-current', 'step');
  }

  // 32 alerts of one rack: one notification, whose title names the rack.
  await expect
    .poll(
      () => page.evaluate(() => (window as unknown as { __notified: string[] }).__notified.length),
      { timeout: 20_000 }
    )
    .toBe(1);
  const [title] = await page.evaluate(
    () => (window as unknown as { __notified: string[] }).__notified
  );
  expect(title).toContain('r05');
});
