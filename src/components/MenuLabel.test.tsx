import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MenuLabel } from './MenuLabel';

describe('MenuLabel', () => {
  it("writes an item's name in medium weight and the primary text color", () => {
    render(<MenuLabel>Drain…</MenuLabel>);
    expect(screen.getByText('Drain…')).toHaveClass('font-medium', 'text-(--color-text-primary)');
  });

  it('leaves a danger item its red: only the weight changes', () => {
    render(<MenuLabel danger>Power off…</MenuLabel>);
    const label = screen.getByText('Power off…');
    expect(label).toHaveClass('font-medium');
    expect(label.className).not.toMatch(/text-/);
  });
});
