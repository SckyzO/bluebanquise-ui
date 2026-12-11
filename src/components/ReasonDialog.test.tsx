import { fireEvent, render, screen } from '@testing-library/react';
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
});
