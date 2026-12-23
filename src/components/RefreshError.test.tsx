import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RefreshError } from './RefreshError';

describe('RefreshError', () => {
  it('puts a warning triangle before its sentence, for the eye only', () => {
    render(<RefreshError error="Prometheus does not answer." />);
    const said = screen.getByText('Could not refresh: Prometheus does not answer.');
    const icon = said.previousElementSibling;
    expect(icon).toHaveClass('lucide-triangle-alert');
    expect(icon).toHaveAttribute('aria-hidden', 'true');
  });

  it('shows nothing, triangle included, when the refresh worked', () => {
    const { container } = render(<RefreshError error={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});
