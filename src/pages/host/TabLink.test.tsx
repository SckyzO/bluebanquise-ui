import { fireEvent, render, screen } from '@testing-library/react';
import { ArrowDown } from 'lucide-react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { TabLink } from './TabLink';

const inRouter = { wrapper: MemoryRouter };

describe('TabLink', () => {
  it('ends with an arrow that is not part of its name, and hands its tab to onTab', () => {
    const onTab = vi.fn();
    render(
      <TabLink tab="logs" onTab={onTab}>
        Logs tab
      </TabLink>,
      inRouter
    );
    const link = screen.getByRole('link', { name: 'Logs tab' });
    const icons = link.querySelectorAll('svg');
    expect(icons).toHaveLength(1);
    expect(icons[0]).toHaveAttribute('aria-hidden', 'true');
    expect(link.lastElementChild).toBe(icons[0]);
    fireEvent.click(link);
    expect(onTab).toHaveBeenCalledWith('logs');
  });

  it('keeps the icon a child brings, and adds no arrow of its own', () => {
    render(
      <TabLink tab="overview" onTab={vi.fn()}>
        {'3 steps to production'}
        <ArrowDown aria-hidden />
      </TabLink>,
      inRouter
    );
    const link = screen.getByRole('link', { name: '3 steps to production' });
    const icons = link.querySelectorAll('svg');
    expect(icons).toHaveLength(1);
    expect(icons[0]).toHaveClass('lucide-arrow-down');
  });
});
