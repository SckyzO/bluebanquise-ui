import { render, screen } from '@testing-library/react';
import { ArrowDown } from 'lucide-react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { SectionLink } from './SectionLink';

const inRouter = {
  wrapper: ({ children }: { children: React.ReactNode }) => (
    <MemoryRouter initialEntries={['/hosts/c017/logs?range=6h']}>{children}</MemoryRouter>
  ),
};

describe('SectionLink', () => {
  it('ends with an arrow that is not part of its name', () => {
    render(<SectionLink section="logs">Logs</SectionLink>, inRouter);
    const link = screen.getByRole('link', { name: 'Logs' });
    const icons = link.querySelectorAll('svg');
    expect(icons).toHaveLength(1);
    expect(icons[0]).toHaveAttribute('aria-hidden', 'true');
    expect(link.lastElementChild).toBe(icons[0]);
  });

  it('keeps the icon a child brings, and adds no arrow of its own', () => {
    render(
      <SectionLink section="overview">
        {'3 steps to production'}
        <ArrowDown aria-hidden />
      </SectionLink>,
      inRouter
    );
    const link = screen.getByRole('link', { name: '3 steps to production' });
    const icons = link.querySelectorAll('svg');
    expect(icons).toHaveLength(1);
    expect(icons[0]).toHaveClass('lucide-arrow-down');
  });

  it("points at the section of the host the page is on, with the page's parameters", () => {
    render(<SectionLink section="probes">All 9</SectionLink>, inRouter);
    expect(screen.getByRole('link', { name: 'All 9' })).toHaveAttribute(
      'href',
      '/hosts/c017/probes?range=6h'
    );
  });
});
