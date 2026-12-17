import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { drainReasonMax } from '../data/validate';
import { ReasonDialog } from './ReasonDialog';

function renderDialog(props: Partial<Parameters<typeof ReasonDialog>[0]> = {}) {
  const onConfirm = vi.fn();
  const onClose = vi.fn();
  render(
    <ReasonDialog
      title="Acknowledge c017"
      text="The error stops being latched."
      max={1000}
      confirmLabel="Acknowledge"
      onConfirm={onConfirm}
      onClose={onClose}
      {...props}
    />
  );
  const type = (text: string) =>
    fireEvent.change(screen.getByRole('textbox', { name: /Reason/ }), { target: { value: text } });
  const confirm = () => screen.getByRole('button', { name: 'Acknowledge' });
  return { onConfirm, onClose, type, confirm };
}

describe('ReasonDialog', () => {
  it('keeps Confirm disabled until the reason is valid, without a message for an empty field', () => {
    const { type, confirm } = renderDialog();
    expect(confirm()).toBeDisabled();
    expect(screen.queryByText('A reason is required.')).not.toBeInTheDocument();
    type('   ');
    expect(confirm()).toBeDisabled();
    type('disk replaced');
    expect(confirm()).toBeEnabled();
  });

  it('opens with its initial value, valid at once', () => {
    const { confirm } = renderDialog({ initialValue: 'DIMM B2 replaced' });
    expect(screen.getByRole('textbox', { name: /Reason/ })).toHaveValue('DIMM B2 replaced');
    expect(screen.getByText('16/1000')).toBeInTheDocument();
    expect(confirm()).toBeEnabled();
  });

  it('shows the hint under the field', () => {
    renderDialog({ hint: <>From jdoe's note, 20 min ago</> });
    const hint = screen.getByText("From jdoe's note, 20 min ago");
    expect(screen.getByRole('textbox', { name: /Reason/ })).toHaveAccessibleDescription(
      "From jdoe's note, 20 min ago"
    );
    expect(hint).toBeInTheDocument();
  });

  it('counts the characters against the limit as the user types', () => {
    const { type } = renderDialog({ max: 50 });
    expect(screen.getByText('0/50')).toBeInTheDocument();
    type('  disk replaced  ');
    expect(screen.getByText('13/50')).toBeInTheDocument();
  });

  it('says why a reason is refused, under the field, and never cuts it', () => {
    const { type, confirm } = renderDialog({ max: 10 });
    type('twelve chars');
    expect(screen.getByText('At most 10 characters: this reason has 12.')).toBeInTheDocument();
    expect(confirm()).toBeDisabled();
    expect(screen.getByRole('textbox', { name: /Reason/ })).toHaveValue('twelve chars');
    type('two\nlines');
    expect(screen.getByText(/One line only/)).toBeInTheDocument();
  });

  it('names the text by its noun: "this note has 1001"', () => {
    const { confirm } = renderDialog({ label: 'Note', noun: 'note' });
    fireEvent.change(screen.getByRole('textbox', { name: /Note/ }), {
      target: { value: 'x'.repeat(1001) },
    });
    expect(screen.getByText('At most 1000 characters: this note has 1001.')).toBeInTheDocument();
    expect(confirm()).toBeDisabled();
  });

  it('takes 193 characters of a drain reason for jdoe, and refuses 194', () => {
    const max = drainReasonMax('jdoe');
    expect(max).toBe(193);
    const { type } = renderDialog({
      confirmLabel: 'Drain',
      max,
      noLeadingDash: true,
    });
    const drain = () => screen.getByRole('button', { name: 'Drain' });
    type('x'.repeat(193));
    expect(drain()).toBeEnabled();
    type('x'.repeat(194));
    expect(drain()).toBeDisabled();
    expect(screen.getByText('At most 193 characters: this reason has 194.')).toBeInTheDocument();
    expect(screen.getByText('194/193')).toBeInTheDocument();
    type('-force');
    expect(drain()).toBeDisabled();
    expect(screen.getByText('A reason cannot start with "-".')).toBeInTheDocument();
  });

  it('sends the reason without the spaces around it, and closes on Cancel', () => {
    const { type, confirm, onConfirm, onClose } = renderDialog();
    type('  disk replaced  ');
    fireEvent.click(confirm());
    expect(onConfirm).toHaveBeenCalledWith('disk replaced');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('names its dismiss button Cancel, unless the caller names it otherwise', () => {
    const { onClose } = renderDialog({ cancelLabel: 'Keep the plan' });
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Keep the plan' }));
    expect(onClose).toHaveBeenCalled();
  });

  describe('focus', () => {
    function Opener({
      removeOpener = false,
      disableOpener = false,
    }: {
      removeOpener?: boolean;
      disableOpener?: boolean;
    }) {
      const [open, setOpen] = useState(false);
      const [gone, setGone] = useState(false);
      const [done, setDone] = useState(false);
      return (
        <>
          <h1>Host c017</h1>
          {!gone && (
            <button disabled={done} onClick={() => setOpen(true)}>
              Start maintenance
            </button>
          )}
          {open && (
            <ReasonDialog
              title="Start maintenance"
              text="No probes."
              max={100}
              confirmLabel="Start"
              onConfirm={() => {
                setOpen(false);
                if (removeOpener) setGone(true);
                if (disableOpener) setDone(true);
              }}
              onClose={() => setOpen(false)}
            />
          )}
        </>
      );
    }
    const openFrom = () => {
      const opener = screen.getByRole('button', { name: 'Start maintenance' });
      act(() => opener.focus());
      fireEvent.click(opener);
      return opener;
    };

    it('puts the focus on the Reason field when it opens', () => {
      render(<Opener />);
      openFrom();
      expect(screen.getByRole('textbox', { name: /Reason/ })).toHaveFocus();
    });

    it('gives the focus back to the button that opened it, on Cancel, Escape and confirm', () => {
      render(<Opener />);
      const opener = openFrom();
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(opener).toHaveFocus();

      openFrom();
      fireEvent.keyDown(screen.getByRole('textbox', { name: /Reason/ }), { key: 'Escape' });
      expect(opener).toHaveFocus();

      openFrom();
      fireEvent.change(screen.getByRole('textbox', { name: /Reason/ }), {
        target: { value: 'fans' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Start' }));
      expect(opener).toHaveFocus();
    });

    it('falls back to the page heading when the opener is gone', () => {
      render(<Opener removeOpener />);
      openFrom();
      fireEvent.change(screen.getByRole('textbox', { name: /Reason/ }), {
        target: { value: 'fans' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Start' }));
      expect(screen.queryByRole('button', { name: 'Start maintenance' })).toBeNull();
      expect(screen.getByRole('heading', { name: 'Host c017' })).toHaveFocus();
    });

    it('gives the focus to the page heading when its opener was disabled by the action', () => {
      render(<Opener disableOpener />);
      openFrom();
      fireEvent.change(screen.getByRole('textbox', { name: /Reason/ }), {
        target: { value: 'fans' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Start' }));
      expect(screen.getByRole('button', { name: 'Start maintenance' })).toBeDisabled();
      expect(screen.getByRole('heading', { name: 'Host c017' })).toHaveFocus();
    });

    it('leaves the focus where a click puts it, right after the dialog has given it back', () => {
      render(<Opener />);
      const opener = openFrom();
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(opener).toHaveFocus();
      // A click on the page, away from any control, takes the focus off the button: the click
      // decides, not the dialog that closed a moment ago.
      act(() => opener.blur());
      expect(screen.getByRole('heading', { name: 'Host c017' })).not.toHaveFocus();
      expect(document.body).toHaveFocus();
    });
  });
});
