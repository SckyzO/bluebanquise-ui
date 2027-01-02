import { toast } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToolsContext } from '../../app/site';
import { drainReasonMax } from '../../data/validate';
import { ActionDialog, WARNING_LINE_TONE } from './ActionDialog';
import type { ActionItem } from './actionText';
import { dialogSource, itemOf, jobOf, names } from './fixtures/dialog';
import { powerWarning } from './guards';
import { impactOf } from './impact';
import { NodeActionDialogs } from './NodeActionDialogs';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

afterEach(() => vi.clearAllMocks());

const CONTEXT = 'HostHighTemperature in rack r10';
const PREFILL = 'HostHighTemperature in rack r10, ';

function mount(
  item: ActionItem = itemOf('drain', ['c301', 'c302', 'c303', 'c304']),
  {
    prefill = PREFILL,
    onConfirm,
    user = 'jdoe',
  }: { prefill?: string; onConfirm?: (reason: string) => void; user?: string } = {}
) {
  const harness = dialogSource();
  const onClose = vi.fn();
  render(
    harness.wrap(
      <ActionDialog
        item={item}
        context={CONTEXT}
        prefill={prefill}
        onClose={onClose}
        onConfirm={onConfirm}
      />,
      'operator',
      user
    )
  );
  return { ...harness, onClose };
}

const reason = () => screen.getByRole('textbox', { name: /^Reason/ });
const count = () => screen.queryByRole('textbox', { name: /^Type \d+ to confirm/ });
const button = (name: string) => screen.getByRole('button', { name });
const tags = () =>
  within(screen.getByRole('list', { name: 'Nodes' }))
    .getAllByRole('listitem')
    .map((li) => li.textContent);

describe('ActionDialog', () => {
  it('prefills the reason with the cursor at its end', () => {
    mount();
    const dialog = screen.getByRole('dialog', { name: 'Drain 4 nodes' });
    // The context: the system, then where the dialog comes from.
    expect(within(dialog).getByText('Slurm')).toBeInTheDocument();
    expect(within(dialog).getByText(CONTEXT)).toBeInTheDocument();
    expect(tags()).toEqual(['c301', 'c302', 'c303', 'c304']);
    const field = reason() as HTMLTextAreaElement;
    expect(field).toHaveValue(PREFILL);
    expect(field).toHaveFocus();
    expect(field.selectionStart).toBe(PREFILL.length);
    expect(field.selectionEnd).toBe(PREFILL.length);
    expect(field).toHaveAccessibleDescription('Slurm shows it as the drain reason: [jdoe] …');
    // The prefill is a reason already: Confirm reads like the title, and is the danger one.
    expect(button('Drain 4 nodes')).toBeEnabled();
  });

  it("says the session's user in the drain reason and counts their name in its length", () => {
    mount(itemOf('drain', ['c301']), { prefill: '', user: 'alice' });
    expect(reason()).toHaveAccessibleDescription('Slurm shows it as the drain reason: [alice] …');
    const max = drainReasonMax('alice');
    fireEvent.change(reason(), { target: { value: 'x'.repeat(max) } });
    expect(button('Drain c301')).toBeEnabled();
    fireEvent.change(reason(), { target: { value: 'x'.repeat(max + 1) } });
    expect(button('Drain c301')).toBeDisabled();
  });

  it('lists the left-out nodes with their word', () => {
    mount(
      itemOf(
        'powerOn',
        ['c303'],
        [
          { host: 'c301', why: 'already on' },
          { host: 'c302', why: 'already on' },
        ]
      )
    );
    expect(screen.getByRole('dialog', { name: 'Power on c303' })).toBeInTheDocument();
    expect(screen.getByText('Left out: c301, c302 (already on)')).toBeInTheDocument();
  });

  it('with 17 nodes, Confirm stays disabled until "17" is typed', () => {
    const { packs, recordAction } = mount(itemOf('drain', names(17)), { prefill: 'cooling' });
    // Past 16, the set is folded.
    expect(screen.getByText('c[001-017]')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show the 17' })).toBeInTheDocument();
    const typed = count()!;
    expect(typed).toHaveAccessibleName(/^Type 17 to confirm/);
    expect(typed).toHaveAccessibleDescription('Asked above 16 nodes, for every action.');
    const confirm = button('Drain 17 nodes');
    expect(confirm).toBeDisabled();
    // Empty is not wrong yet; a count that is not the set's is.
    expect(typed).not.toHaveAttribute('aria-invalid');
    fireEvent.change(typed, { target: { value: '16' } });
    expect(confirm).toBeDisabled();
    expect(typed).toHaveAttribute('aria-invalid', 'true');
    fireEvent.change(typed, { target: { value: '17' } });
    expect(confirm).toBeEnabled();
    expect(typed).not.toHaveAttribute('aria-invalid');
    fireEvent.click(confirm);
    expect(packs.drain).toHaveBeenCalledExactlyOnceWith(names(17), 'cooling', 'jdoe');
    expect(recordAction).toHaveBeenCalledTimes(1);
  });

  it('asks the count with the number in bold, and gives it as the placeholder', () => {
    mount(itemOf('drain', names(17)), { prefill: 'cooling' });
    const typed = count()!;
    expect(typed).toHaveAccessibleName('Type 17 to confirm');
    expect(typed).toHaveAttribute('placeholder', '17');
    const label = document.querySelector<HTMLElement>(`label[for="${typed.id}"]`)!;
    expect(within(label).getByText('17').tagName).toBe('STRONG');
  });

  it('removing a tag clears the typed count and asks the new one; at 16 nodes the field goes', () => {
    const { packs } = mount(itemOf('drain', names(18)), { prefill: 'cooling' });
    fireEvent.click(button('Show the 18'));
    expect(tags()).toEqual(names(18));
    fireEvent.change(count()!, { target: { value: '18' } });
    expect(button('Drain 18 nodes')).toBeEnabled();

    fireEvent.click(button('Remove c018'));
    expect(count()).toHaveValue('');
    expect(count()).toHaveAccessibleName(/^Type 17 to confirm/);
    expect(button('Drain 17 nodes')).toBeDisabled();
    // The count typed for the set before does not pass for this one.
    fireEvent.change(count()!, { target: { value: '18' } });
    expect(button('Drain 17 nodes')).toBeDisabled();
    fireEvent.change(count()!, { target: { value: '17' } });
    expect(button('Drain 17 nodes')).toBeEnabled();

    fireEvent.click(button('Remove c017'));
    expect(count()).toBeNull();
    fireEvent.click(button('Drain 16 nodes'));
    expect(packs.drain).toHaveBeenCalledExactlyOnceWith(names(16), 'cooling', 'jdoe');
  });

  it('the last tag cannot be removed', () => {
    mount(itemOf('drain', ['c001', 'c002']));
    fireEvent.click(button('Remove c002'));
    expect(tags()).toEqual(['c001']);
    expect(screen.queryByRole('button', { name: 'Remove c001' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Drain c001' })).toBeInTheDocument();
    expect(button('Drain c001')).toBeEnabled();
  });

  it('gives the focus to the tag now in the place of the one removed, else to the reason', () => {
    mount(itemOf('drain', ['c301', 'c302', 'c303', 'c304']));
    fireEvent.click(button('Remove c302'));
    expect(tags()).toEqual(['c301', 'c303', 'c304']);
    expect(button('Remove c303')).toHaveFocus();
    // The last tag went: the one before it is now at the end.
    fireEvent.click(button('Remove c304'));
    expect(button('Remove c303')).toHaveFocus();
    // One tag left, which cannot be removed: the reason takes the focus.
    fireEvent.click(button('Remove c303'));
    expect(tags()).toEqual(['c301']);
    expect(reason()).toHaveFocus();
  });

  it('Show the 17 opens the set with the focus on its first tag', () => {
    mount(itemOf('drain', names(17)), { prefill: 'cooling' });
    fireEvent.click(button('Show the 17'));
    expect(tags()).toEqual(names(17));
    expect(button('Remove c001')).toHaveFocus();
  });

  it('shows the impact, and the warning of a large power change', () => {
    const { source } = mount(itemOf('powerReset', names(51)), { prefill: 'cooling' });
    const lines = impactOf('powerReset', names(51), {
      ...source.getSnapshot(),
      hasSlurmrestd: true,
    });
    expect(lines.length).toBeGreaterThan(0);
    const impact = screen.getByRole('list', { name: 'Impact' });
    expect(
      within(impact)
        .getAllByRole('listitem')
        .map((li) => li.textContent)
    ).toEqual(lines.map((l) => l.text));
    const warning = powerWarning('powerReset', [names(50), ['c051']])!;
    for (const sentence of warning) expect(screen.getByText(sentence)).toBeInTheDocument();
    // Read with the dialog, on open.
    const dialog = screen.getByRole('dialog', { name: 'Power reset 51 nodes' });
    expect(dialog).toHaveAccessibleDescription(expect.stringContaining(warning.join(' ')));
    expect(dialog).toHaveAccessibleDescription(expect.stringContaining(lines[0]!.text));
    expect(screen.getByText('Operation')).toBeInTheDocument();
  });

  it('is described by its impact while it asks, and by who sent it once it shows the result', () => {
    const { source } = mount(itemOf('powerReset', ['c001']), { prefill: 'hung' });
    const [lead] = impactOf('powerReset', ['c001'], {
      ...source.getSnapshot(),
      hasSlurmrestd: true,
    });
    const dialog = screen.getByRole('dialog', { name: 'Power reset c001' });
    // Read on open, after the title: what the action does to the node.
    expect(dialog.getAttribute('aria-describedby')!.split(' ')).toContain(
      screen.getByRole('list', { name: 'Impact' }).id
    );
    expect(dialog).toHaveAccessibleDescription(lead!.text);
    fireEvent.click(button('Power reset c001'));
    expect(screen.getByRole('dialog', { name: /^Power reset c001: / })).toHaveAccessibleDescription(
      /^Sent at .+ by jdoe$/
    );
  });

  it('a warning line says it is one', () => {
    const { source, wrap } = dialogSource();
    const latched = source.getSnapshot().hosts.find((h) => h.latched);
    expect(latched).toBeDefined();
    const name = latched!.name;
    // Resume on a latched node warns that it keeps its error.
    render(
      wrap(
        <ActionDialog
          item={itemOf('resume', [name])}
          context={null}
          prefill="back"
          onClose={() => {}}
        />
      )
    );
    expect(screen.getByText(`${name} still has a latched error.`).closest('li')).toHaveTextContent(
      `Warning: ${name} still has a latched error.`
    );
    // No context: the system alone.
    expect(screen.getByRole('dialog', { name: `Resume ${name}` })).toHaveTextContent('Slurm');
  });

  it.each([
    ['drain', 'The jobs of this host are not known. No new job starts on it.'],
    ['powerOff', 'The jobs of this host are not known.'],
  ] as const)('says before %s that the jobs of the host are not known', (key, text) => {
    const { source, wrap } = dialogSource();
    const seen = source.getSnapshot();
    vi.spyOn(source, 'getSnapshot').mockReturnValue({
      ...seen,
      reads: { ...seen.reads, jobs: { asOf: null, failure: null } },
      jobs: { running: [], pending: [] },
    });
    render(
      wrap(
        <ActionDialog item={itemOf(key, ['c001'])} context={null} prefill="" onClose={() => {}} />
      )
    );
    const impact = screen.getByRole('list', { name: 'Impact' });
    expect(impact).toHaveTextContent(text);
    expect(impact).not.toHaveTextContent('No job runs');
  });

  it.each([
    [['slurmrestd'], 'The jobs of this host are not known.'],
    [[], 'No job runs on this node.'],
  ] as const)('on a site without the Slurm pack, with the tools %j, says "%s"', (tools, text) => {
    const { source, wrap } = dialogSource();
    const seen = source.getSnapshot();
    const failure = {
      kind: 'absent' as const,
      message: '',
      since: 0,
      count: 2,
      refusedLogin: false,
    };
    vi.spyOn(source, 'getSnapshot').mockReturnValue({
      ...seen,
      hosts: seen.hosts.map((h) => ({ ...h, slurm: null })),
      reads: {
        ...seen.reads,
        slurmSummary: { asOf: null, failure },
        jobs: { asOf: null, failure: null },
      },
      sources: { ...seen.sources, slurm: { ...seen.sources.slurm, asOf: 0, failure } },
      jobs: { running: [], pending: [] },
    });
    render(
      <ToolsContext value={new Set(tools)}>
        {wrap(
          <ActionDialog
            item={itemOf('powerOff', ['c001'])}
            context={null}
            prefill=""
            onClose={() => {}}
          />
        )}
      </ToolsContext>
    );
    expect(screen.getByRole('list', { name: 'Impact' })).toHaveTextContent(text);
  });

  it('the first impact line leads, in a heavier weight; a warning keeps its amber', () => {
    const { source, wrap } = dialogSource();
    const name = source.getSnapshot().hosts.find((h) => h.latched)!.name;
    render(
      wrap(
        <ActionDialog
          item={itemOf('resume', [name])}
          context={null}
          prefill="back"
          onClose={() => {}}
        />
      )
    );
    const [lead, ...rest] = within(screen.getByRole('list', { name: 'Impact' })).getAllByRole(
      'listitem'
    );
    expect(lead).toHaveTextContent('1 node takes jobs again.');
    expect(lead).toHaveClass('font-medium');
    expect(lead).not.toHaveClass(WARNING_LINE_TONE);
    const warning = rest.find((li) => li.textContent?.includes('still has a latched error'))!;
    expect(warning).not.toHaveClass('font-medium');
    expect(warning).toHaveClass(WARNING_LINE_TONE);
  });

  it('editing the typed count clears the refusal line', () => {
    // The operator default: Power reset on 17 nodes is the admin's, refused at send.
    mount(itemOf('powerReset', names(17)), { prefill: 'cooling' });
    fireEvent.change(count()!, { target: { value: '17' } });
    fireEvent.click(button('Power reset 17 nodes'));
    expect(screen.getByRole('alert')).toHaveTextContent('Admin only on more than one node.');
    fireEvent.change(count()!, { target: { value: '1' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('a 51-node Power reset dialog has no alert until a refusal', () => {
    // The operator default: Power reset on 51 nodes is the admin's, refused at send.
    mount(itemOf('powerReset', names(51)), { prefill: 'cooling' });
    expect(screen.getByText(/^51 nodes in 2 batches of 50/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // Removing a tag changes the batches and the count, and is still not announced.
    fireEvent.click(button('Show the 51'));
    fireEvent.click(button('Remove c051'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // 50 nodes go at once: the warning goes too.
    expect(screen.queryByText(/batches of 50/)).not.toBeInTheDocument();
    fireEvent.change(count()!, { target: { value: '50' } });
    fireEvent.click(button('Power reset 50 nodes'));
    expect(screen.getByRole('alert')).toHaveTextContent('Admin only on more than one node.');
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('Next boot on 20 nodes goes in one call: no batches', () => {
    mount(itemOf('bootPxe', names(20)), { prefill: 'reinstall' });
    expect(screen.queryByText(/^In \d+ batches/)).not.toBeInTheDocument();
  });

  it("a refusal shows the pack's message, and nothing is written", () => {
    const { packs, recordAction, onClose } = mount(itemOf('drain', ['c304']), {
      prefill: 'cooling',
    });
    vi.mocked(packs.drain).mockImplementation(() => {
      throw new Error('Slurm refused: the node is in reservation maint_r04');
    });
    fireEvent.click(button('Drain c304'));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Slurm refused: the node is in reservation maint_r04'
    );
    // Said once, under Confirm, which it describes: no toast besides.
    expect(toast.error).not.toHaveBeenCalled();
    expect(button('Drain c304')).toHaveAccessibleDescription(
      'Slurm refused: the node is in reservation maint_r04'
    );
    expect(recordAction).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    // The form stays, to change the reason or the nodes and try again: a change clears the line.
    expect(button('Drain c304')).toBeEnabled();
    fireEvent.change(reason(), { target: { value: 'cooling, after the reservation' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(button('Drain c304')).not.toHaveAccessibleDescription();
  });

  it('removing a tag clears the refusal line', () => {
    const { packs } = mount(itemOf('drain', ['c303', 'c304']), { prefill: 'cooling' });
    vi.mocked(packs.drain).mockImplementation(() => {
      throw new Error('Slurm refused: the node is in reservation maint_r04');
    });
    fireEvent.click(button('Drain 2 nodes'));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    fireEvent.click(button('Remove c304'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('Enter in the reason sends nothing', () => {
    const { packs, recordAction } = mount();
    fireEvent.keyDown(reason(), { key: 'Enter', code: 'Enter' });
    fireEvent.submit(reason());
    expect(packs.drain).not.toHaveBeenCalled();
    expect(recordAction).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Drain 4 nodes' })).toBeInTheDocument();
  });

  it('the admin rule counts the nodes left out, as the menu did', () => {
    // Two nodes checked, one already on: an operator's Power on is still a power change on two.
    const { packs, recordAction } = mount(
      itemOf('powerOn', ['c303'], [{ host: 'c301', why: 'already on' }]),
      { prefill: 'rack back' }
    );
    fireEvent.click(button('Power on c303'));
    expect(screen.getByRole('alert')).toHaveTextContent('Admin only on more than one node.');
    expect(toast.error).not.toHaveBeenCalled();
    expect(packs.power).not.toHaveBeenCalled();
    expect(recordAction).not.toHaveBeenCalled();
  });

  it("refuses a reason the pack would refuse, with the action's limit", () => {
    mount(itemOf('drain', ['c304']), { prefill: '' });
    expect(button('Drain c304')).toBeDisabled();
    fireEvent.change(reason(), { target: { value: '-x' } });
    expect(screen.getByText('A reason cannot start with "-".')).toBeInTheDocument();
    expect(button('Drain c304')).toBeDisabled();
    // Where the reason goes stays said while it is refused.
    const hint = 'Slurm shows it as the drain reason: [jdoe] …';
    expect(screen.getByText(hint)).toBeInTheDocument();
    expect(reason()).toHaveAccessibleDescription(`${hint} A reason cannot start with "-".`);
  });

  it('Take out: the caller sends, with the drain limits and its own word', () => {
    const onConfirm = vi.fn();
    const { packs, recordAction } = mount(itemOf('takeOut', ['c017']), {
      prefill: '  cooling  ',
      onConfirm,
    });
    expect(screen.getByRole('dialog', { name: 'Take c017 out of production' })).toBeInTheDocument();
    fireEvent.click(button('Take out c017'));
    expect(onConfirm).toHaveBeenCalledExactlyOnceWith('cooling');
    expect(packs.drain).not.toHaveBeenCalled();
    expect(recordAction).not.toHaveBeenCalled();
  });

  it('a role change closes the dialog and sends nothing', () => {
    const { wrap, packs } = dialogSource();
    const onClose = vi.fn();
    const request = { item: itemOf('powerReset', ['c001', 'c002']) };
    const ui = (
      <NodeActionDialogs request={request} context={CONTEXT} prefill="cooling" onClose={onClose} />
    );
    const { rerender } = render(wrap(ui, 'admin'));
    expect(screen.getByRole('dialog', { name: 'Power reset 2 nodes' })).toBeInTheDocument();
    rerender(wrap(ui, 'operator'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(packs.power).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('Expire silence lists each silence with its nodes, ends them and writes one entry', () => {
    const { packs, recordAction, source } = mount(itemOf('expireSilence', ['svc4']), {
      prefill: 'chrony fixed',
    });
    // svc4's seeded silence: NodeClockSkew, by akim.
    const id = source.getSnapshot().silences[0]!.id;
    const short = `${id.slice(0, 8)}…`;
    expect(screen.getByRole('dialog', { name: 'Expire silence on svc4' })).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).getByText('Alertmanager')).toBeInTheDocument();
    expect(
      within(screen.getByRole('list', { name: 'Impact' }))
        .getAllByRole('listitem')
        .map((li) => li.textContent)
    ).toEqual([
      '1 alert notifies again.',
      `Ends silence ${short} on svc4: NodeClockSkew, by akim, "chrony rework on svc4".`,
    ]);
    fireEvent.click(button('Expire silence on svc4'));
    expect(packs.expireSilence).toHaveBeenCalledExactlyOnceWith(id);
    expect(recordAction).toHaveBeenCalledExactlyOnceWith(
      { hosts: ['svc4'], action: 'Expire silence', text: 'chrony fixed' },
      'jdoe'
    );
    // Alertmanager starts no job: the result is done at once, with what it answered.
    expect(
      screen.getByRole('dialog', { name: 'Expire silence on svc4: 1 of 1 done' })
    ).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Nodes' })).toHaveTextContent(
      `svc4Done: Silence ${short} expired`
    );
    // The result says it: no toast repeats it.
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('a note goes to the note dialog on the nodes of the item, and Edit inventory opens nothing', () => {
    const { wrap } = dialogSource();
    const { rerender } = render(
      wrap(
        <NodeActionDialogs
          request={{ item: itemOf('note', ['c301', 'c302']) }}
          context={CONTEXT}
          prefill=""
          onClose={() => {}}
        />
      )
    );
    expect(screen.getByRole('dialog', { name: 'Add a note to 2 nodes' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Nodes' })).not.toBeInTheDocument();
    rerender(
      wrap(
        <NodeActionDialogs
          request={{ item: itemOf('editInventory', ['c301']) }}
          context={CONTEXT}
          prefill=""
          onClose={() => {}}
        />
      )
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('Take out with no onConfirm drains under its own name; with one, the caller takes the reason', () => {
    const { wrap, packs, recordAction } = dialogSource();
    const four = ['c301', 'c302', 'c303', 'c304'];
    const { unmount } = render(
      wrap(
        <NodeActionDialogs
          request={{ item: itemOf('takeOut', four) }}
          context={null}
          prefill="PSU swap"
          onClose={() => {}}
        />
      )
    );
    fireEvent.click(button('Take out 4 nodes'));
    expect(packs.drain).toHaveBeenCalledExactlyOnceWith(four, 'PSU swap', 'jdoe');
    expect(recordAction).toHaveBeenCalledExactlyOnceWith(
      { hosts: four, action: 'Take out of production', text: 'PSU swap' },
      'jdoe'
    );
    expect(
      screen.getByRole('dialog', { name: 'Take 4 nodes out of production: 0 of 4 done' })
    ).toBeInTheDocument();
    unmount();

    // The host page passes its own: its run sends the steps.
    const onConfirm = vi.fn();
    render(
      wrap(
        <NodeActionDialogs
          request={{ item: itemOf('takeOut', ['c301']) }}
          context={null}
          prefill="PSU swap"
          onClose={() => {}}
          onConfirm={onConfirm}
        />
      )
    );
    const dialog = screen.getByRole('dialog', { name: 'Take c301 out of production' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Take out c301' }));
    expect(onConfirm).toHaveBeenCalledExactlyOnceWith('PSU swap');
    expect(packs.drain).toHaveBeenCalledTimes(1);
  });

  it('onSent gets each action sent, a retry too, and the result shows the note', () => {
    const { wrap, packs, publish } = dialogSource();
    const onSent = vi.fn();
    const four = ['c301', 'c302', 'c303', 'c304'];
    render(
      wrap(
        <NodeActionDialogs
          request={{ item: itemOf('drain', four) }}
          context={CONTEXT}
          prefill={PREFILL}
          onClose={() => {}}
          onSent={onSent}
          resultNote="c[301-304] are now assigned to you."
        />
      )
    );
    // A refusal sent nothing: the caller hears nothing.
    vi.mocked(packs.drain).mockImplementationOnce(() => {
      throw new Error('Slurm refused: the node is in reservation maint_r04');
    });
    fireEvent.click(button('Drain 4 nodes'));
    expect(onSent).not.toHaveBeenCalled();
    expect(screen.queryByText('c[301-304] are now assigned to you.')).not.toBeInTheDocument();

    fireEvent.click(button('Drain 4 nodes'));
    expect(onSent).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        id: 'j-drain-1',
        key: 'drain',
        hosts: four,
        reason: PREFILL.trim(),
      })
    );
    expect(screen.getByText('c[301-304] are now assigned to you.')).toBeInTheDocument();

    const drained = { ok: true, detail: 'drained' };
    const refused = { ok: false, detail: 'Slurm refused: the node is in reservation maint_r04' };
    act(() =>
      publish([
        jobOf('j-drain-1', four, { c301: drained, c302: drained, c303: refused, c304: refused }),
      ])
    );
    fireEvent.click(button('Retry the 2 failed'));
    expect(onSent).toHaveBeenCalledTimes(2);
    expect(onSent).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'j-drain-2', hosts: ['c303', 'c304'] })
    );
  });
});
