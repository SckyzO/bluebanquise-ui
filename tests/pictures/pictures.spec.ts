// The pictures of the wiki, one test each, in the app's light theme and in its dark one. The pages
// name them: images/<name>-light.png and images/<name>-dark.png, in wiki/. `readme/` is
// for the README too. git ignores both folders. A picture that goes from this list goes from its folder.
//
// A view names what a reader must find in its picture (`shows`): the test fails when the page no
// longer has it on the screen.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { openAtSize, openSettings, openStorm } from '../e2e/helpers';
import { freeze } from '../still';

type View = {
  open: (page: Page) => Promise<unknown>;
  shows: (page: Page) => Locator[];
  /**
   * The picture is of this part alone, at two pixels for one, so that it fills a page and stays sharp.
   * With several, it is of the area that holds them all, and a small margin.
   */
  part?: (page: Page) => Locator | Locator[];
  /** The window, when the one of the config would leave the part too wide for its place. */
  window?: { width: number; height: number };
};

const h1 = (page: Page, name: string) => page.getByRole('heading', { name, level: 1 });
const at = (url: string) => (page: Page) => page.goto(url);
const director = (page: Page) => page.getByRole('region', { name: 'Director' });
const clusterMap = (page: Page) => page.getByRole('region', { name: 'Cluster map' });
const hostsMap = (page: Page) => page.getByRole('region', { name: 'Hosts', exact: true });
/**
 * The Overview, or the page of `path`, at that size. The clock moves on before the change: the charts know a cluster by the
 * time it starts, and at the same one they would keep the numbers of the 488 hosts.
 */
const atSize = (page: Page, size: 'Small' | 'Large', path = '/') =>
  openAtSize(page, size, path, () => freeze(page, SECOND));
/** What the Overview's list has first, once it has its rows. */
const firstNeed = (page: Page) => inTable(page, 'What needs someone', 'c330');
const inTable = (page: Page, name: string, text: string) =>
  page.getByRole('table', { name }).getByText(text, { exact: true }).first();

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/**
 * The GPU scenario of the Director up to its step 4, and 3 minutes more: the GPU of g042 is lost,
 * its probes fail, and Supervision drains it while a job still runs there. The clock moves a minute
 * at a time at most, all of which the simulator plays, and only once the page shows the move before:
 * each step then finds the cluster in the same state every time.
 */
async function drainG042(page: Page) {
  await page.goto('/hosts/g042?director=1');
  await director(page).getByRole('button', { name: 'GPU failure on g042' }).click();
  const steps = director(page).getByRole('list', { name: 'Steps' }).getByRole('listitem');
  const next = director(page).getByRole('button', { name: /^(Start|Next step)$/ });
  const play = async (step: number) => {
    await next.click();
    await expect(steps.nth(step - 1)).toHaveAttribute('aria-current', 'step');
  };
  await play(1);
  await freeze(page, MINUTE);
  await expect(page.getByText('1 firing', { exact: true })).toBeVisible();
  await play(2);
  await freeze(page, 2 * MINUTE);
  await expect(page.getByText('2 firing', { exact: true })).toBeVisible();
  // Step 3 only opens the Overview, and step 4 comes back.
  await play(3);
  await expect(h1(page, 'Overview')).toBeVisible();
  await play(4);
  await expect(h1(page, 'g042')).toBeVisible();
  const failed = 2 * MINUTE;
  await freeze(page, failed + 5 * SECOND);
  await expect(page.getByText('Draining', { exact: true })).toBeVisible();
  for (const minutes of [1, 2, 3]) {
    await freeze(page, failed + minutes * MINUTE + 5 * SECOND);
    await expect(
      page.getByText(new RegExp(` failed ${minutes} min ago and 1 more; draining, by supervision$`))
    ).toBeVisible();
  }
}

/** The page of g042 at that step, the Director closed. */
async function openG042(page: Page) {
  await drainG042(page);
  await director(page).getByRole('button', { name: 'Close' }).click();
  await expect(director(page)).toHaveCount(0);
}

const todo = (page: Page) =>
  page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Back to production' }) });
const issue = (page: Page) => page.getByRole('dialog', { name: /^Slurm: drained/ });

/** The open panel or dialog of that name. */
const dialog = (page: Page, name: string | RegExp) => page.getByRole('dialog', { name });
/** A dialog without the page behind it: its first child is the backdrop. */
const box = (modal: Locator) => modal.locator('xpath=./*[2]');
const drainForm = (page: Page) => page.getByRole('region', { name: 'Drain or resume' });
const button = (within: Page | Locator, name: string | RegExp) =>
  within.getByRole('button', { name });
const field = (within: Locator, name: string | RegExp) => within.getByRole('textbox', { name });

/** Opens a menu of the page, or of the panel over it, and picks one of its items. */
async function pick(page: Page, within: Page | Locator, menu: RegExp, item: RegExp) {
  await button(within, menu).click();
  await page.getByRole('menuitem', { name: item }).click();
}

/** Hosts, with every host of `nodes` selected. */
async function selectHosts(page: Page, nodes: string) {
  await page.goto(`/hosts?nodes=${nodes}`);
  await page.getByRole('checkbox', { name: 'Select all rows' }).locator('xpath=..').click();
  await expect(page.locator('[data-selection-bar]')).toBeVisible();
}
const selection = (page: Page) => page.locator('[data-selection-bar]');

const consolePanel = (page: Page) => page.getByRole('region', { name: 'Console', exact: true });

/** "Add a probe", on that kind of probe. */
async function openAddProbe(page: Page, kind: string) {
  await page.goto('/hosts?tab=groups');
  await button(page, 'Add a probe…').click();
  await dialog(page, 'Add a probe').getByText(kind, { exact: true }).click();
}
/** The probe goes on every compute node. */
async function onCompute(panel: Locator) {
  const groups = panel.getByRole('combobox', { name: 'Groups' });
  await groups.fill('fn_compute');
  await groups.press('Enter');
}

const ADDED_WIDGETS = ['Slurm queue', 'Maintenances', 'Nodes and racks', 'Storage'];
const widget = (page: Page, title: string) =>
  page.getByRole('region', { name: title, exact: true });

/** What "Add widget" opens. */
const widgetsPanel = (page: Page) => page.getByRole('dialog', { name: 'Widgets' });

const VIEWS: Record<string, View> = {
  'readme/overview': {
    open: at('/'),
    shows: (page) => [
      h1(page, 'Overview'),
      page.getByText('Unassigned issues', { exact: true }),
      page.getByText('Compute in production', { exact: true }),
      firstNeed(page),
      clusterMap(page),
      page.getByRole('heading', { name: 'Load and power' }),
    ],
  },
  'readme/host': {
    open: openG042,
    shows: (page) => [
      page.getByText('Out of production: 2 to fix', { exact: true }),
      page.getByText('3 firing', { exact: true }),
      page.getByRole('heading', { name: 'Back to production' }),
      page.getByText('Resume in Slurm', { exact: true }),
    ],
  },
  'readme/operations': {
    open: at('/operations?issue=c098'),
    shows: (page) => [
      page.getByRole('group', { name: 'Stages' }).getByText('Detected', { exact: true }),
      issue(page).getByRole('heading', { name: 'What they have in common' }),
      issue(page).getByText('IB port 1 errors climb, cable to check'),
      issue(page).getByRole('button', { name: 'Comment', exact: true }),
    ],
  },
  // The two close views of the wiki's first page, beside the map.
  'shots/home-host': {
    // Narrower: the page is then whole in its width, and still readable at a third of it.
    window: { width: 1440, height: 1440 },
    open: openG042,
    // From the title to the third step, as wide as the page.
    part: (page) => [
      page.getByRole('main').getByRole('heading', { name: 'g042' }),
      button(page, /^Actions/),
      button(todo(page), 'Probe now'),
    ],
    shows: (page) => [
      page.getByText('Out of production: 2 to fix', { exact: true }),
      button(todo(page), 'Probe now'),
      page.getByRole('heading', { name: 'Metrics' }),
    ],
  },
  'shots/home-team': {
    // Under 1920 px: the wider panel is too wide for the shape of the home page's pictures.
    window: { width: 1440, height: 1440 },
    open: at('/operations?issue=c098'),
    part: (page) => [
      issue(page).getByRole('heading', { name: 'Nodes' }),
      issue(page).getByRole('table', { name: 'Nodes' }),
      issue(page).getByText('Assigned', { exact: true }),
    ],
    shows: (page) => [
      issue(page).getByRole('heading', { name: 'What they have in common' }),
      issue(page).getByText('IB port 1 errors climb, cable to check'),
      issue(page).getByText('Assigned', { exact: true }),
    ],
  },
  'shots/display': {
    window: { width: 1440, height: 900 },
    open: async (page) => {
      await page.goto('/');
      await expect(firstNeed(page)).toBeVisible();
      await page.getByRole('button', { name: 'Display', exact: true }).click();
    },
    part: (page) => page.getByRole('dialog', { name: 'Display' }),
    shows: (page) => {
      const panel = page.getByRole('dialog', { name: 'Display' });
      return [
        panel,
        panel.getByRole('radiogroup', { name: 'Charts in the tiles' }),
        panel.getByText('Rings compact', { exact: true }),
        panel.getByRole('button', { name: 'Reset' }),
      ];
    },
  },
  'shots/add-widget': {
    window: { width: 1440, height: 900 },
    open: async (page) => {
      await page.goto('/');
      await expect(firstNeed(page)).toBeVisible();
      await page.getByRole('button', { name: 'Add widget', exact: true }).click();
      await widgetsPanel(page).getByRole('button', { name: 'Add Power', exact: true }).click();
      // The focus goes to the widget that came, and opens the tooltip of its button.
      const up = widgetsPanel(page).getByRole('button', { name: 'Move Power up' });
      await expect(up).toBeFocused();
      await up.blur();
    },
    part: widgetsPanel,
    shows: (page) => [
      widgetsPanel(page).getByText('Always here', { exact: true }),
      widgetsPanel(page).getByRole('button', { name: 'Where to add Load' }),
      widgetsPanel(page).getByRole('button', { name: 'Move Power up' }),
      widgetsPanel(page).getByRole('button', { name: 'Reset' }),
    ],
  },
  'shots/widgets': {
    // Two widgets a row, as large as on a laptop, and the whole page in the window.
    window: { width: 1440, height: 2400 },
    open: async (page) => {
      await page.goto('/');
      await expect(firstNeed(page)).toBeVisible();
      await page.getByRole('button', { name: 'Add widget', exact: true }).click();
      const panel = widgetsPanel(page);
      // The four together, and not the first beside "What happened".
      const [first, ...others] = ADDED_WIDGETS;
      await panel.getByRole('button', { name: `Where to add ${first}`, exact: true }).click();
      await page.getByRole('menuitem', { name: 'On a new line' }).click();
      for (const title of others) {
        await panel.getByRole('button', { name: `Add ${title}`, exact: true }).click();
      }
      await panel.getByRole('button', { name: 'Close drawer' }).click();
      await expect(panel).toHaveCount(0);
    },
    part: (page) => ADDED_WIDGETS.map((title) => widget(page, title)),
    shows: (page) => [
      ...ADDED_WIDGETS.map((title) => widget(page, title)),
      widget(page, 'Slurm queue').getByRole('table'),
      widget(page, 'Maintenances').getByRole('list', { name: 'Maintenances' }),
      widget(page, 'Nodes and racks').getByRole('list', { name: 'My nodes' }),
      widget(page, 'Storage').getByRole('list', { name: 'Storage' }),
    ],
  },
  'shots/map': {
    open: async (page) => {
      await page.goto('/');
      // The card is as high as the list beside it.
      await expect(firstNeed(page)).toBeVisible();
    },
    part: clusterMap,
    shows: (page) => [
      clusterMap(page),
      clusterMap(page).getByRole('heading', { name: 'Cluster map' }),
      clusterMap(page).getByRole('radiogroup', { name: 'Map layer' }),
      clusterMap(page).getByRole('button', { name: /^c017,/ }),
      clusterMap(page).getByRole('list', { name: 'Legend' }),
    ],
  },
  'shots/map-hosts': {
    open: (page) => atSize(page, 'Small'),
    part: hostsMap,
    shows: (page) => [
      hostsMap(page).getByRole('heading', { name: 'Hosts' }),
      hostsMap(page).getByRole('link', { name: /^c01, / }),
      hostsMap(page).getByRole('link', { name: /^io2, / }),
    ],
  },
  'shots/map-racks': {
    open: (page) => atSize(page, 'Large'),
    part: clusterMap,
    shows: (page) => [
      clusterMap(page).getByRole('radiogroup', { name: 'Map view' }),
      clusterMap(page).getByRole('group', { name: 'Iceberg 2', exact: true }),
      clusterMap(page).getByRole('button', { name: /^r202, / }),
    ],
  },
  'shots/hosts': {
    open: at('/hosts'),
    shows: (page) => [
      h1(page, 'Hosts'),
      ...['c145', 'Error', 'Unknown', 'Maintenance'].map((text) => inTable(page, 'Hosts', text)),
    ],
  },
  'shots/racks': {
    open: (page) => atSize(page, 'Large', '/hosts?tab=racks'),
    shows: (page) => [
      h1(page, 'Hosts'),
      page.getByRole('tab', { name: /^Racks/ }),
      ...['r202', 'Iceberg 2', '32 / 32'].map((text) => inTable(page, 'Racks', text)),
      page.locator('aside').getByRole('link', { name: /^Error/ }),
    ],
  },
  'shots/slurm': {
    open: at('/slurm'),
    shows: (page) => [
      h1(page, 'Slurm'),
      page.getByText('Out of production', { exact: true }).first(),
      ...['cpu', 'gpu'].map((name) => inTable(page, 'Partitions by node state', name)),
      page.getByRole('heading', { name: 'Node map' }),
    ],
  },
  'shots/slurm-small': {
    open: (page) => atSize(page, 'Small', '/slurm'),
    shows: (page) => [
      h1(page, 'Slurm'),
      page.getByRole('radio', { name: 'Table' }),
      ...['c01', 'g04'].map((name) => inTable(page, 'Slurm nodes', name)),
      page.getByRole('button', { name: 'Resume c07' }),
    ],
  },
  'shots/alerts': {
    open: at('/alerts'),
    shows: (page) => [
      h1(page, 'Alerts'),
      page.getByText('BlueBanquiseHostError', { exact: true }),
      page.getByRole('button', { name: /^Silence host/ }).first(),
      page.getByRole('heading', { name: 'Silences' }),
    ],
  },
  'shots/alerts-storm': {
    open: async (page) => {
      await openStorm(page, () => freeze(page, SECOND));
      await page.locator('[data-group="NodeDown"]').click();
    },
    shows: (page) => [
      h1(page, 'Alerts'),
      page.locator('[data-group="NodeDown"]').getByText(/^whole rack r202 \(32\), and /),
      page.getByRole('button', { name: 'Silence rack r202 2 h…' }),
      page.getByRole('table', { name: 'NodeDown alerts' }),
    ],
  },
  'shots/logs': {
    open: at('/logs'),
    shows: (page) => [
      h1(page, 'Logs'),
      // The list follows its last line.
      page.getByRole('log', { name: 'Host logs' }).getByRole('button', { name: /INFO/ }).last(),
    ],
  },
  'shots/profile': {
    open: at('/profile?tab=appearance'),
    shows: (page) => [
      h1(page, 'Profile'),
      page.getByRole('heading', { name: 'Appearance' }),
      page.getByRole('radio', { name: 'Deep Blue' }).locator('xpath=..'),
      page.getByRole('tabpanel', { name: 'Appearance' }).getByText('Accent color'),
    ],
  },
  'shots/settings': {
    open: (page) => openSettings(page, 'general'),
    shows: (page) => [
      h1(page, 'Settings'),
      page.getByText('Cluster name', { exact: true }),
      page.getByRole('heading', { name: 'Services' }),
    ],
  },
  'shots/director': {
    open: drainG042,
    shows: (page) => [
      page.getByText('Out of production: 2 to fix', { exact: true }),
      director(page).getByText('Supervision probe fails, on_fail drains g042'),
      director(page).getByRole('button', { name: 'Next step' }),
    ],
  },
  // The pages of wiki/use/, one for each task.
  'shots/task-take': {
    window: { width: 1440, height: 860 },
    open: at('/operations?issue=c145'),
    part: (page) => page.getByRole('dialog'),
    shows: (page) => [button(page.getByRole('dialog'), 'Assign to me')],
  },
  'shots/task-take-over': {
    open: async (page) => {
      await page.goto('/operations?issue=c098');
      await button(issue(page), 'Reassign…').click();
    },
    part: (page) => box(page.getByRole('alertdialog')),
    shows: (page) => [button(page.getByRole('alertdialog'), 'Reassign')],
  },
  'shots/task-actions-menu': {
    window: { width: 1440, height: 900 },
    open: async (page) => {
      await page.goto('/hosts/c017');
      await button(page, /^Actions/).click();
    },
    shows: (page) => [
      h1(page, 'c017'),
      page.getByRole('menuitem', { name: /^Acknowledge error…/ }),
      page.getByRole('menuitem', { name: /^Drain…|^Resume…/ }),
    ],
  },
  'shots/task-select': {
    window: { width: 1440, height: 900 },
    open: (page) => selectHosts(page, 'c[001-020]'),
    shows: (page) => [
      h1(page, 'Hosts'),
      selection(page).getByText('20 selected'),
      button(selection(page), 'Probe now'),
    ],
  },
  'shots/task-many': {
    open: async (page) => {
      await selectHosts(page, 'c[001-020]');
      await pick(page, selection(page), /^Actions/, /^Drain…/);
      await field(page.getByRole('dialog'), /^Reason/).fill('switch replacement');
    },
    part: (page) => box(page.getByRole('dialog')),
    shows: (page) => [
      field(page.getByRole('dialog'), 'Type 19 to confirm'),
      button(page.getByRole('dialog'), 'Drain 19 nodes'),
    ],
  },
  'shots/task-result': {
    open: async (page) => {
      await selectHosts(page, 'c[328-331]');
      await pick(page, selection(page), /^Power/, /^Network \(PXE\)/);
      const asks = page.getByRole('dialog');
      await field(asks, /^Reason/).fill('reinstall');
      await button(asks, /^Next boot: network/).click();
      await freeze(page, MINUTE);
      await expect(button(asks, /^Retry/).first()).toBeVisible();
    },
    part: (page) => box(page.getByRole('dialog')),
    shows: (page) => [button(page.getByRole('dialog'), 'Retry c330')],
  },
  'shots/task-take-out': {
    open: async (page) => {
      await page.goto('/hosts/c004');
      await pick(page, page, /^Actions/, /^Take out of production…/);
      await field(page.getByRole('dialog'), /^Reason/).fill('DIMM swap');
    },
    part: (page) => box(page.getByRole('dialog')),
    shows: (page) => [
      page.getByRole('dialog').getByRole('list', { name: 'Impact' }),
      button(page.getByRole('dialog'), 'Take out'),
    ],
  },
  'shots/task-back': {
    window: { width: 1440, height: 1100 },
    open: at('/hosts/c017'),
    part: todo,
    shows: (page) => [
      todo(page).getByText('Resume in Slurm', { exact: true }),
      button(todo(page), 'Run the remaining steps…'),
    ],
  },
  'shots/task-run': {
    open: async (page) => {
      await page.goto('/hosts/c211');
      await button(todo(page), 'Run the remaining steps…').click();
    },
    part: (page) => box(page.getByRole('dialog')),
    shows: (page) => [button(page.getByRole('dialog'), /^Run \d steps?$/)],
  },
  'shots/task-drain-form': {
    window: { width: 1440, height: 1100 },
    open: async (page) => {
      await page.goto('/slurm');
      await field(page.getByRole('main'), 'Nodes').fill('c[001-004]');
      await field(page.getByRole('main'), /^Reason/).fill('disk swap');
    },
    part: drainForm,
    shows: (page) => [
      drainForm(page).getByRole('button', { name: 'Drain', exact: true }),
      drainForm(page).getByRole('button', { name: 'Resume', exact: true }),
    ],
  },
  'shots/task-power-menu': {
    window: { width: 1440, height: 900 },
    open: async (page) => {
      await page.goto('/hosts/c004');
      await button(page, 'Power').click();
    },
    shows: (page) => [
      h1(page, 'c004'),
      page.getByRole('menuitem', { name: /^Power off…/ }),
      page.getByRole('menuitem', { name: /^BIOS setup…/ }),
    ],
  },
  'shots/task-power-off': {
    open: async (page) => {
      await page.goto('/hosts/c004');
      await pick(page, page, /^Power$/, /^Power off…/);
      await field(page.getByRole('dialog'), /^Reason/).fill('DIMM swap');
    },
    part: (page) => box(page.getByRole('dialog')),
    shows: (page) => [page.getByRole('dialog').getByRole('list', { name: 'Impact' })],
  },
  'shots/task-plan': {
    open: async (page) => {
      await page.goto('/operations?tab=planned');
      await button(page, 'Plan a maintenance').click();
      const plan = dialog(page, 'Plan a maintenance');
      await plan.getByLabel('Nodes').fill('c[065-068]');
      await plan.getByLabel(/^Reason/).fill('BIOS 2.4');
    },
    part: (page) => box(dialog(page, 'Plan a maintenance')),
    shows: (page) => [button(dialog(page, 'Plan a maintenance'), 'Plan maintenance')],
  },
  'shots/task-planned': {
    window: { width: 1440, height: 900 },
    open: at('/operations?tab=planned'),
    shows: (page) => [
      page.getByRole('tab', { name: /^Planned/ }),
      button(page, 'Plan a maintenance'),
    ],
  },
  'shots/task-silence': {
    open: async (page) => {
      await page.goto('/hosts/c145');
      await pick(page, page, /^Actions/, /^Silence…/);
      await field(page.getByRole('dialog'), /^Comment/).fill('Fan ordered, here on Monday');
    },
    part: (page) => box(page.getByRole('dialog')),
    shows: (page) => [
      page.getByRole('dialog').getByRole('group', { name: 'Scope' }),
      button(page.getByRole('dialog'), 'Create silence'),
    ],
  },
  'shots/task-alert': {
    window: { width: 1440, height: 900 },
    open: async (page) => {
      await page.goto('/alerts');
      await button(page.getByRole('main'), /^BlueBanquiseHostError on c145/).click();
    },
    shows: (page) => [button(page.getByRole('dialog'), /^Silence host 2 h/)],
  },
  'shots/task-logs': {
    window: { width: 1440, height: 1100 },
    open: at('/logs?unit=slurmd'),
    shows: (page) => [
      h1(page, 'Logs'),
      page.getByRole('log', { name: 'Host logs' }).getByText('INFO', { exact: true }).last(),
    ],
  },
  'shots/task-log-line': {
    window: { width: 1440, height: 900 },
    open: async (page) => {
      await page.goto('/logs?host=c017');
      await page.getByRole('log', { name: 'Host logs' }).getByRole('button').last().click();
    },
    shows: (page) => [dialog(page, 'Log line')],
  },
  'shots/task-console': {
    window: { width: 1440, height: 1100 },
    open: async (page) => {
      await openG042(page);
      await page
        .getByRole('main')
        .getByRole('link', { name: /^Console/ })
        .click();
      await field(consolePanel(page), 'Find in the console').fill('NVRM');
      await button(consolePanel(page), 'Next').click();
    },
    part: consolePanel,
    shows: (page) => [
      consolePanel(page).getByText('Line 2 of 2', { exact: true }),
      consolePanel(page).getByText(/GPU is lost\. Reboot the system/),
      button(consolePanel(page), 'Previous'),
      button(consolePanel(page), 'Next'),
    ],
  },
  'shots/task-test-probe': {
    window: { width: 1440, height: 800 },
    open: async (page) => {
      await page.goto('/hosts/c017/probes');
      await button(page, 'Test a probe…').click();
      await button(page.getByRole('dialog'), 'Run').click();
      await freeze(page, 10 * SECOND);
      await expect(button(page.getByRole('dialog'), 'Run again')).toBeEnabled();
    },
    part: (page) => page.getByRole('dialog'),
    shows: (page) => [
      page.getByRole('dialog').getByText(/exit code 2/),
      button(page.getByRole('dialog'), 'Add it to a group…'),
    ],
  },
  'shots/task-probe-pack': {
    window: { width: 2560, height: 1000 },
    open: async (page) => {
      await openAddProbe(page, 'Probe of the pack');
      const panel = dialog(page, 'Add a probe');
      await panel.getByRole('combobox', { name: 'Probe' }).fill('Filesystem mounted');
      await panel.getByRole('option', { name: 'Filesystem mounted' }).click();
      await field(panel, 'Arguments').fill('/scratch 10.20.5.1@o2ib:/scratch');
      await onCompute(panel);
      await field(panel, /^On these hosts/).focus();
      await button(panel, 'Try it').click();
      await freeze(page, 10 * SECOND);
      // The panel asks for the number of hosts only until the trial has ended: one host fails here.
      await expect(button(panel, 'Copy the lines')).toBeEnabled();
    },
    part: (page) => dialog(page, 'Add a probe'),
    shows: (page) => [
      dialog(page, 'Add a probe').getByText(/^1 of 4 fails\./),
      button(dialog(page, 'Add a probe'), 'Copy the lines'),
    ],
  },
  'shots/task-probe-query': {
    window: { width: 2560, height: 1000 },
    open: async (page) => {
      await openAddProbe(page, 'Prometheus query');
      const panel = dialog(page, 'Add a probe');
      await button(panel, 'GPU memory temperature').click();
      await field(panel, 'Threshold').fill('80');
      const groups = panel.getByRole('combobox', { name: 'Groups' });
      await groups.fill('fn_gpu');
      await groups.press('Enter');
      await field(panel, 'Threshold').focus();
    },
    part: (page) => dialog(page, 'Add a probe'),
    shows: (page) => [dialog(page, 'Add a probe').getByText(/^No host would fail/)],
  },
  'shots/task-logbook': {
    open: async (page) => {
      await page.goto('/hosts/c017');
      await button(todo(page), 'Logbook entry…').click();
      const entry = page.getByRole('dialog');
      await field(entry, /^What was done/).fill('Changed DIMM A3');
      await field(entry, /^Part/).fill('32 GB DDR5');
      await field(entry, /^Serial/).fill('S4N0X1234');
      await field(entry, /^Ticket/).fill('RMA-8841');
    },
    part: (page) => box(page.getByRole('dialog')),
    shows: (page) => [button(page.getByRole('dialog'), 'Add entry')],
  },
  'shots/task-journal': {
    window: { width: 1440, height: 900 },
    open: at('/operations?tab=journal'),
    shows: (page) => [
      field(page.getByRole('main'), 'Search the journal'),
      page.getByRole('table', { name: 'Journal' }).getByRole('row').nth(3),
    ],
  },
};

const THEMES = { light: 'light', dark: 'deep-blue' };

/** The tooltips on the screen: the page holds each one from the start, with no opacity until it opens. */
const openTooltips = (page: Page) =>
  page
    .getByRole('tooltip', { includeHidden: true })
    .evaluateAll(
      (all) =>
        all.filter((el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
          .length
    );

/** The area that holds these parts, and a margin. */
async function areaOf(parts: Locator[]) {
  const margin = 16;
  const boxes = await Promise.all(parts.map(async (part) => (await part.boundingBox())!));
  const x = Math.min(...boxes.map((box) => box.x)) - margin;
  const y = Math.min(...boxes.map((box) => box.y)) - margin;
  const right = Math.max(...boxes.map((box) => box.x + box.width)) + margin;
  const bottom = Math.max(...boxes.map((box) => box.y + box.height)) + margin;
  return { x, y, width: right - x, height: bottom - y };
}

/** The picture of the page or of a part of it, once two in a row are the same. */
async function picture(page: Page, part?: Locator | Locator[]): Promise<Buffer> {
  const still = { animations: 'disabled', caret: 'hide' } as const;
  let last: Buffer = Buffer.alloc(0);
  await expect
    .poll(async () => {
      const before = last;
      if (Array.isArray(part)) {
        last = await page.screenshot({ ...still, clip: await areaOf(part) });
      } else {
        last = await (part ?? page).screenshot(still);
      }
      return last.equals(before);
    })
    .toBe(true);
  return last;
}

for (const [name, { open, shows, part, window }] of Object.entries(VIEWS)) {
  test.describe(() => {
    if (part) test.use({ deviceScaleFactor: 2 });
    if (window) test.use({ viewport: window });
    for (const [suffix, theme] of Object.entries(THEMES)) {
      test(`${name}-${suffix}`, async ({ page }) => {
        await freeze(page);
        await page.addInitScript((theme) => {
          localStorage.setItem('bbui.appearance', JSON.stringify({ theme }));
        }, theme);
        await open(page);
        await expect(page.locator('html.deep-blue')).toHaveCount(theme === 'deep-blue' ? 1 : 0);
        // A click leaves the mouse on its button, which then draws as hovered.
        await page.mouse.move(0, 0);
        await page.evaluate(async () => void (await document.fonts.ready));
        await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
        await expect.poll(() => openTooltips(page)).toBe(0);
        await expect(page.locator('[aria-busy="true"]:visible')).toHaveCount(0);
        await expect(page.getByText(/^Loading/).locator('visible=true')).toHaveCount(0);
        for (const shown of shows(page)) await expect(shown).toBeInViewport({ ratio: 1 });
        const file = `${process.env.PICTURES_RESULTS}/images/${name}-${suffix}.png`;
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, await picture(page, part?.(page)));
      });
    }
  });
}
