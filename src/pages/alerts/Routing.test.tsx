import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Routing } from './Routing';

describe('Routing', () => {
  it('states the inhibition rule the simulator applies', () => {
    render(<Routing />);
    const rule = screen.getByText(/inhibits/);
    expect(rule).toHaveTextContent(
      'A firing NodeDown inhibits the BlueBanquiseHostError and NodeBMCUnreachable alerts of its host.'
    );
    expect(screen.queryByText(/maintenance/)).toBeNull();
  });
});
