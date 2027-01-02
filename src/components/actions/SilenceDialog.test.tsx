import { toast } from '@sckyzo/cosmos-react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CAN_ALL } from '../../data/fixtures/can';
import { SILENCE_UNTIL_MAINTENANCE_MS } from '../../data/silences';
import type { Can } from '../../data/source';
import { heldAnswer } from '../../test-answer';
import { dialogSource, itemOf, names, SENT_AT } from './fixtures/dialog';
import type { MenuItem } from './menuItems';
import { NodeActionDialogs, type NodeActionRequest } from './NodeActionDialogs';
import { SilenceDialog } from './SilenceDialog';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

// jsdom draws no layout: the calendar scrolls its day into view.
Element.prototype.scrollIntoView = () => {};

// The browser is in Paris, an hour ahead of the UTC the app shows: the pickers draw in the
// browser's zone, and the dialog must still read and write the Times zone.
const savedTZ = process.env.TZ;
beforeEach(() => {
  process.env.TZ = 'Europe/Paris';
});
afterEach(() => {
  vi.clearAllMocks();
  if (savedTZ === undefined) delete process.env.TZ;
  else process.env.TZ = savedTZ;
});

const CONTEXT = 'HostHighTemperature in rack r04';
const PREFILL = 'HostHighTemperature in rack r04, ';
const ID = '3f2a1b2c-5d6e-4f70-8a9b-0c1d2e3f4a5b';
const HOUR = 3600e3;

/** The silence dialog on `hosts` of the seeded cluster at 11:21 UTC, its packs stubbed. */
function mount(
  hosts: string[],
  {
    alertname = null,
    prefill = PREFILL,
    can = CAN_ALL,
    hours,
  }: { alertname?: string | null; prefill?: string; can?: Can; hours?: number } = {}
) {
  const harness = dialogSource(undefined, can);
  vi.mocked(harness.packs.silence).mockReturnValue(ID);
  const onClose = vi.fn();
  render(
    harness.wrap(
      <SilenceDialog
        item={itemOf('silence', hosts)}
        alertname={alertname}
        context={CONTEXT}
        prefill={prefill}
        hours={hours}
        onClose={onClose}
      />
    )
  );
  return { ...harness, onClose };
}

const dialog = () => screen.getByRole('dialog');
const radio = (name: string) => within(dialog()).getByRole('radio', { name });
/** The choices of a radio group, by their names, in order. */
function expectChoices(group: string, choices: string[]) {
  const options = within(within(dialog()).getByRole('group', { name: group })).getAllByRole(
    'radio'
  );
  expect(options).toHaveLength(choices.length);
  options.forEach((el, i) => expect(el).toHaveAccessibleName(choices[i]));
}
/** "Until the maintenance ends", described by why it is disabled. */
const until = () => radio('Until the maintenance ends');
const titled = (name: string) => expect(screen.getByRole('dialog', { name })).toBeInTheDocument();
const matchers = () =>
  within(screen.getByRole('list', { name: 'Matchers' }))
    .getAllByRole('listitem')
    .map((li) => li.textContent);
const comment = () => screen.getByRole('textbox', { name: /^Comment/ }) as HTMLTextAreaElement;
const confirm = () => screen.getByRole('button', { name: 'Create silence' });
const type = (name: string | RegExp, value: string) =>
  fireEvent.change(within(dialog()).getByLabelText(name), { target: { value } });
const timesError = () => {
  const ids = within(dialog()).getByLabelText('End time').getAttribute('aria-describedby') ?? '';
  return ids === '' ? '' : (document.getElementById(ids)?.textContent ?? '');
};

describe('SilenceDialog', () => {
  it("the scope lists the firing alert names, the item's first", () => {
    // c330 fires BlueBanquiseHostError and NodeBMCUnreachable, c017 BlueBanquiseHostError.
    mount(['c330', 'c017'], { alertname: 'NodeBMCUnreachable' });
    titled('Silence NodeBMCUnreachable on 2 nodes');
    // The context: the system, then where the dialog comes from.
    expect(within(dialog()).getByText('Alertmanager')).toBeInTheDocument();
    expect(within(dialog()).getByText(CONTEXT)).toBeInTheDocument();
    expectChoices('Scope', [
      'Only NodeBMCUnreachable',
      'Only BlueBanquiseHostError',
      'Every alert of these nodes',
    ]);
    expect(radio('Only NodeBMCUnreachable')).toBeChecked();

    fireEvent.click(radio('Every alert of these nodes'));
    titled('Silence every alert of 2 nodes');
  });

  it("puts the item's alert first even when it does not fire there, and asks no scope it lacks", () => {
    mount(['c301'], { alertname: 'HostHighTemperature' });
    expectChoices('Scope', ['Only HostHighTemperature', 'Every alert of this node']);
    titled('Silence HostHighTemperature on c301');
  });

  it('the matchers read host = c301 for one host and host =~ c301|c302 for two', () => {
    mount(['c301', 'c302'], { alertname: 'HostHighTemperature' });
    expect(matchers()).toEqual(['alertname = HostHighTemperature', 'host =~ c301|c302']);
    // The matchers follow the tags.
    fireEvent.click(screen.getByRole('button', { name: 'Remove c302' }));
    expect(matchers()).toEqual(['alertname = HostHighTemperature', 'host = c301']);
    fireEvent.click(radio('Every alert of this node'));
    expect(matchers()).toEqual(['host = c301']);
  });

  it('a long host matcher breaks after its pipes, never inside a name', () => {
    mount(['c301', 'c302', 'c303', 'c304'], { alertname: 'HostHighTemperature' });
    const host = within(screen.getByRole('list', { name: 'Matchers' })).getAllByRole(
      'listitem'
    )[1]!;
    expect(host).toHaveTextContent('host =~ c301|c302|c303|c304');
    // A break opportunity after each pipe, and words broken only when one alone is too long.
    expect(host.querySelectorAll('wbr')).toHaveLength(3);
    expect(
      [...host.querySelectorAll('wbr')].map((wbr) => wbr.previousSibling?.textContent)
    ).toEqual(['host =~ c301|', 'c302|', 'c303|']);
    expect(host).toHaveClass('break-words');
    expect(host).not.toHaveClass('break-all');
  });

  it('says what it mutes now, and what still notifies', () => {
    mount(['c330', 'c017'], { alertname: 'BlueBanquiseHostError' });
    const impact = within(screen.getByRole('list', { name: 'Impact' }));
    expect(impact.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Mutes 2 firing alerts now.',
      'NodeDown and the other alerts on these nodes still notify.',
    ]);
    fireEvent.click(radio('Every alert of these nodes'));
    expect(
      within(screen.getByRole('list', { name: 'Impact' }))
        .getAllByRole('listitem')
        .map((li) => li.textContent)
    ).toEqual(['Mutes 3 firing alerts now.']);
  });

  it('defaults to 4 h, or to "Until the maintenance ends" when every host is in maintenance', () => {
    mount(['c301']);
    expectChoices('For', [
      '1 h',
      '4 h',
      '12 h',
      '24 h',
      '48 h',
      'Until the maintenance ends',
      'Custom',
    ]);
    expect(radio('4 h')).toBeChecked();
    cleanup();

    // c211 and c212 are in maintenance.
    mount(['c211', 'c212']);
    expect(until()).toBeChecked();
    expect(until()).toBeEnabled();
  });

  it('opens on the length asked, among the others when they lack it', () => {
    // In maintenance, where it would open on "Until the maintenance ends".
    const { packs } = mount(['c211', 'c212'], { hours: 2 });
    expectChoices('For', [
      '1 h',
      '2 h',
      '4 h',
      '12 h',
      '24 h',
      '48 h',
      'Until the maintenance ends',
      'Custom',
    ]);
    expect(radio('2 h')).toBeChecked();
    fireEvent.click(confirm());
    expect(packs.silence).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ endsAt: SENT_AT + 2 * HOUR }),
      'jdoe'
    );
    cleanup();

    mount(['c301'], { hours: 12 });
    expect(within(dialog()).getAllByRole('radio', { name: '12 h' })).toHaveLength(1);
    expect(radio('12 h')).toBeChecked();
  });

  it('where nothing ends a silence with a maintenance, no "Until the maintenance ends", and 4 h even when every host is in maintenance', () => {
    // c211 and c212 are in maintenance.
    mount(['c211', 'c212'], { can: { ...CAN_ALL, silenceLinks: false } });
    expectChoices('For', ['1 h', '4 h', '12 h', '24 h', '48 h', 'Custom']);
    expect(radio('4 h')).toBeChecked();
    expect(confirm()).toBeEnabled();
  });

  it('that chip is disabled with "c301 is not in maintenance."', () => {
    mount(['c211', 'c301']);
    expect(until()).toBeDisabled();
    expect(until()).toHaveAccessibleDescription('c301 is not in maintenance.');
    expect(radio('4 h')).toBeChecked();
    // The node out of maintenance goes: every node left is in it.
    fireEvent.click(screen.getByRole('button', { name: 'Remove c301' }));
    expect(until()).toBeEnabled();
    expect(until()).not.toHaveAccessibleDescription();
    cleanup();

    mount(['c211', 'c301', 'c302', 'c303']);
    expect(until()).toHaveAccessibleDescription('c301 and 2 more are not in maintenance.');
  });

  it('Custom refuses 4 minutes and 31 days', () => {
    mount(['c301']);
    fireEvent.click(radio('Custom'));
    // Prefilled with the end the chip picked before gave, 4 h on, in the Times zone.
    expect(within(dialog()).getByLabelText('End')).toHaveTextContent('17 Dec 2026');
    expect(within(dialog()).getByLabelText('End time')).toHaveValue('15:21');
    expect(confirm()).toBeEnabled();

    type('End time', '11:25');
    expect(timesError()).toBe('Pick an end from 5 minutes to 30 days from now.');
    expect(within(dialog()).getByLabelText('End time')).toHaveAttribute('aria-invalid', 'true');
    expect(confirm()).toBeDisabled();
    type('End time', '11:26');
    expect(timesError()).toBe('');
    expect(confirm()).toBeEnabled();

    // 31 days on is not a day the calendar offers; 30 days and a minute is refused.
    fireEvent.click(within(dialog()).getByLabelText('End'));
    const calendar = screen.getByRole('dialog', { name: 'End calendar' });
    // Its week starts on Monday, as the calendar of Planned.
    expect(within(calendar).getAllByText(/^(Mo|Tu|We|Th|Fr|Sa|Su)$/)[0]).toHaveTextContent('Mo');
    fireEvent.click(within(calendar).getByRole('button', { name: /next month/i }));
    expect(within(calendar).getByRole('button', { name: /January 17th, 2027/ })).toBeDisabled();
    fireEvent.click(within(calendar).getByRole('button', { name: /January 16th, 2027/ }));
    type('End time', '11:22');
    expect(timesError()).toBe('Pick an end from 5 minutes to 30 days from now.');
    expect(confirm()).toBeDisabled();
    type('End time', '11:21');
    expect(confirm()).toBeEnabled();
  });

  it('sends a Custom end in the Times zone', () => {
    const { packs } = mount(['c301']);
    fireEvent.click(radio('Custom'));
    type('End time', '18:40');
    fireEvent.click(confirm());
    expect(packs.silence).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ endsAt: Date.UTC(2026, 11, 17, 18, 40) }),
      'jdoe'
    );
  });

  it('asks a comment, prefilled like a reason, and Alertmanager keeps it', () => {
    mount(['c301'], { prefill: PREFILL });
    const field = comment();
    expect(field).toHaveValue(PREFILL);
    expect(field).toHaveFocus();
    expect(field.selectionStart).toBe(PREFILL.length);
    expect(field).toHaveAccessibleDescription('Alertmanager keeps it, signed jdoe.');
    fireEvent.change(field, { target: { value: '  ' } });
    expect(confirm()).toBeDisabled();
    fireEvent.change(field, { target: { value: 'x'.repeat(1001) } });
    expect(confirm()).toBeDisabled();
    fireEvent.change(field, { target: { value: 'x'.repeat(1000) } });
    expect(confirm()).toBeEnabled();
  });

  it('17 nodes ask the count', () => {
    const { packs } = mount(names(17), { prefill: 'rack r01 rewiring' });
    const typed = screen.getByRole('textbox', { name: /^Type 17 to confirm/ });
    expect(confirm()).toBeDisabled();
    fireEvent.change(typed, { target: { value: '17' } });
    expect(confirm()).toBeEnabled();
    fireEvent.click(confirm());
    expect(packs.silence).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ hosts: names(17), comment: 'rack r01 rewiring' }),
      'jdoe'
    );
  });

  it('turns into its result: the silence, its end and the alerts it mutes now', () => {
    const { packs, recordAction } = mount(['c330'], { alertname: 'BlueBanquiseHostError' });
    fireEvent.change(comment(), { target: { value: 'BMC firmware, jdoe on it' } });
    fireEvent.click(confirm());
    expect(packs.silence).toHaveBeenCalledExactlyOnceWith(
      {
        alertname: 'BlueBanquiseHostError',
        hosts: ['c330'],
        endsAt: SENT_AT + 4 * HOUR,
        comment: 'BMC firmware, jdoe on it',
      },
      'jdoe'
    );
    expect(recordAction).toHaveBeenCalledExactlyOnceWith(
      { hosts: ['c330'], action: 'Silence', text: 'BMC firmware, jdoe on it' },
      'jdoe'
    );
    titled('Silence BlueBanquiseHostError on c330');
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(
      'Alertmanager · asked by you · now'
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Silence 3f2a1b2c… created, ends 15:21 UTC.'
    );
    expect(
      within(screen.getByRole('list', { name: 'Mutes now' }))
        .getAllByRole('listitem')
        .map((li) => li.textContent)
    ).toEqual(['BlueBanquiseHostError on c330']);
    expect(screen.getByText('Comment given: "BMC firmware, jdoe on it"')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
  });

  it('says which alert did not fire, when the one in scope was not firing', () => {
    // c330 fires two other alerts: "No alert fired" would be false.
    mount(['c330'], { alertname: 'HostHighTemperature' });
    fireEvent.click(confirm());
    expect(
      screen.getByText(
        'HostHighTemperature did not fire on c330: the silence mutes it once it does.'
      )
    ).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Mutes now' })).not.toBeInTheDocument();
    cleanup();

    // svc4's NodeClockSkew is silenced already: the scope the host page opens on.
    mount(['svc4']);
    fireEvent.click(confirm());
    expect(
      screen.getByText('NodeClockSkew did not fire on svc4: the silence mutes it once it does.')
    ).toBeInTheDocument();
  });

  it('the until-maintenance silence links itself in the store', async () => {
    const { packs, source } = mount(['c211', 'c212']);
    const link = vi.spyOn(source.store, 'linkSilence').mockResolvedValue();
    fireEvent.click(confirm());
    // A 7-day end for Alertmanager, and the store's link ends it with the maintenance.
    expect(packs.silence).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        hosts: ['c211', 'c212'],
        endsAt: SENT_AT + SILENCE_UNTIL_MAINTENANCE_MS,
      }),
      'jdoe'
    );
    expect(link).toHaveBeenCalledExactlyOnceWith(ID, ['c211', 'c212']);
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Silence 3f2a1b2c… created. It ends with the maintenance of c[211-212], on 24 Dec 11:21 UTC at the latest.'
    );
    // The dialog says it: no toast over the panel repeats the silence or its link.
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('shows the result once the store has answered for the link, and sends one silence', async () => {
    const { answer, resolve } = heldAnswer<void>();
    const { packs, source } = mount(['c211', 'c212']);
    vi.spyOn(source.store, 'linkSilence').mockReturnValue(answer);
    fireEvent.click(confirm());
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(confirm()).toBeDisabled();
    fireEvent.click(confirm());
    expect(packs.silence).toHaveBeenCalledOnce();
    await act(async () => resolve());
    expect(screen.getByRole('status')).toHaveTextContent(/It ends with the maintenance of/);
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
    expect(packs.silence).toHaveBeenCalledOnce();
  });

  it('a link the store refuses keeps the silence, and says its 7-day end', async () => {
    const { packs, source } = mount(['c211', 'c212']);
    vi.spyOn(source.store, 'linkSilence').mockRejectedValue(new Error('Unknown silence: 3f2a1b2c'));
    fireEvent.click(confirm());
    await screen.findByRole('status');
    expect(packs.silence).toHaveBeenCalledOnce();
    expect(packs.expireSilence).not.toHaveBeenCalled();
    // A refused link is the one thing a toast says.
    expect(toast.error).toHaveBeenCalledWith('Not saved', {
      description: 'Unknown silence: 3f2a1b2c',
    });
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Silence 3f2a1b2c… created, ends 24 Dec 11:21 UTC.'
    );
    expect(
      screen.getByText(
        'Not linked to the maintenance: it ends then, even if the maintenance ends first.'
      )
    ).toBeInTheDocument();
  });

  it('shows a refusal under Confirm, and sends nothing more', () => {
    const { packs } = mount(['c301']);
    vi.mocked(packs.silence).mockImplementation(() => {
      throw new Error('A silence needs a comment.');
    });
    fireEvent.click(confirm());
    expect(screen.getByRole('alert')).toHaveTextContent('A silence needs a comment.');
    expect(confirm()).toHaveAccessibleDescription('A silence needs a comment.');
    titled('Silence every alert of c301');
  });

  it('a role change closes it, and sends nothing', () => {
    const harness = dialogSource();
    const onClose = vi.fn();
    const request: NodeActionRequest = { item: itemOf('silence', ['c330']) as MenuItem };
    const ui = (
      <NodeActionDialogs
        request={request}
        alertname="BlueBanquiseHostError"
        context={CONTEXT}
        prefill={PREFILL}
        onClose={onClose}
      />
    );
    const { rerender } = render(harness.wrap(ui, 'operator'));
    titled('Silence BlueBanquiseHostError on c330');
    rerender(harness.wrap(ui, 'viewer'));
    expect(onClose).toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    act(() => {});
    expect(harness.packs.silence).not.toHaveBeenCalled();
  });
});
