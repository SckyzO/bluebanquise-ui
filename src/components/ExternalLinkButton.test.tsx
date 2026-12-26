import { toast } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Flame } from 'lucide-react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { DirectorProvider } from '../app/directorContext';
import type { Director } from '../sim/director';
import { ExternalLinkButton } from './ExternalLinkButton';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

// The demo: what tells it from a live site is its Director.
const demo = ({ children }: { children: ReactNode }) => (
  <DirectorProvider director={{} as Director}>{children}</DirectorProvider>
);

// Where the icon sits against the label, which is a text node.
const iconAt = (button: HTMLElement) => {
  const svg = button.querySelector('svg');
  return svg === button.firstChild ? 'start' : svg === button.lastChild ? 'end' : null;
};

describe('ExternalLinkButton', () => {
  it('is a ghost button with its icon last by default, and says where it would open', () => {
    render(<ExternalLinkButton label="Grafana" url="https://grafana/d/node" />, { wrapper: demo });
    const button = screen.getByRole('button', { name: 'Grafana' });
    expect(iconAt(button)).toBe('end');
    // A ghost button has no border; a secondary one has.
    expect(button).not.toHaveClass('border');
    fireEvent.click(button);
    expect(toast).toHaveBeenCalledWith('Grafana', {
      description: 'Would open https://grafana/d/node',
    });
  });

  it('as a secondary button, draws its border and puts its icon first', () => {
    render(<ExternalLinkButton variant="secondary" label="Alertmanager" url="https://am" />);
    const button = screen.getByRole('button', { name: 'Alertmanager' });
    expect(iconAt(button)).toBe('start');
    expect(button).toHaveClass('border');
  });

  it('forwards its data attributes and its own name to the button', () => {
    render(
      <ExternalLinkButton
        variant="secondary"
        label="Alertmanager"
        url="https://am"
        aria-label="Alertmanager: NodeDown"
        data-row-action="alert:fp1"
      />
    );
    const button = screen.getByRole('button', { name: 'Alertmanager: NodeDown' });
    expect(button).toHaveAttribute('data-row-action', 'alert:fp1');
  });

  it('as an icon, is an outline icon button named by its label, with a tooltip', async () => {
    render(<ExternalLinkButton icon={Flame} label="Prometheus" url="https://prom" />, {
      wrapper: demo,
    });
    const button = screen.getByRole('button', { name: 'Prometheus' });
    expect(button.querySelector('svg')).not.toBeNull();
    expect(button).not.toHaveTextContent('Prometheus');
    await act(async () => button.focus());
    expect(screen.getByRole('tooltip', { name: 'Prometheus' })).toHaveClass('opacity-100');
    // The tooltip says the name: a screen reader does not hear it twice.
    expect(button).not.toHaveAccessibleDescription();
    fireEvent.click(button);
    expect(toast).toHaveBeenCalledWith('Prometheus', { description: 'Would open https://prom' });
  });

  it('as an icon, says its tooltip in place of its name', async () => {
    render(
      <ExternalLinkButton icon={Flame} label="Loki" tooltip="Opens the logs." url="https://l" />
    );
    const button = screen.getByRole('button', { name: 'Loki' });
    await act(async () => button.focus());
    expect(button).toHaveAccessibleDescription('Opens the logs.');
  });

  it('opens the tool in a new tab on a live site, and says nothing', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    render(<ExternalLinkButton label="Grafana" url="https://grafana/d/node" />);
    fireEvent.click(screen.getByRole('button', { name: 'Grafana' }));
    expect(open.mock.calls).toEqual([['https://grafana/d/node', '_blank', 'noopener,noreferrer']]);
    expect(toast).not.toHaveBeenCalled();
  });

  it('draws nothing for a link that is not set, as a button or as an icon', () => {
    const { container } = render(
      <>
        <ExternalLinkButton label="Grafana" url={null} />
        <ExternalLinkButton icon={Flame} label="Prometheus" url={null} />
      </>
    );
    expect(container).toBeEmptyDOMElement();
  });
});
