import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { RouterProvider, createMemoryRouter, useNavigate } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { PreferencesProvider } from '../../app/PreferencesProvider';
import { useNodeMapStyle } from '../../app/useNodeMapStyle';
import type { NodeMapStyle } from '../../components/nodeMapStyle';
import { ConfigContext, DEFAULT_CONFIG } from '../../config';
import { NodeMapStyleSection } from './NodeMapStyleSection';

const EDITED_SITE: NodeMapStyle = {
  preset: 'colorblind',
  states: { slurm: { mix: { intent: 'neutral', fill: 'half', shape: 'diamond' } } },
};
const SHAPES: NodeMapStyle = { preset: 'shapes', states: {} };

// What the maps would draw, next to the section.
function Probe() {
  const { style, personal } = useNodeMapStyle();
  return (
    <>
      <p data-testid="drawn">{style.preset + JSON.stringify(style.states)}</p>
      <p data-testid="personal">{personal === null ? 'none' : personal.preset}</p>
    </>
  );
}

function Nav() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => void navigate('/?tab=configuration')}>
      go to Configuration
    </button>
  );
}

function Harness({ site }: { site: NodeMapStyle }) {
  const [current, setCurrent] = useState(site);
  const router = useState(() =>
    createMemoryRouter([
      {
        path: '/',
        element: (
          <>
            <NodeMapStyleSection id="node-map-style" title="Node map style" />
            <Probe />
            <Nav />
            <button type="button" onClick={() => setCurrent(SHAPES)}>
              admin changes the site
            </button>
          </>
        ),
      },
    ])
  )[0];
  return (
    <ConfigContext value={{ config: { ...DEFAULT_CONFIG, nodeMapStyle: current }, warning: null }}>
      <PreferencesProvider>
        <RouterProvider router={router} useTransitions={false} />
      </PreferencesProvider>
    </ConfigContext>
  );
}

const show = (site: NodeMapStyle = DEFAULT_CONFIG.nodeMapStyle) => render(<Harness site={site} />);
const own = () => fireEvent.click(screen.getByRole('radio', { name: /^My own style/ }));
const siteRadio = () => screen.getByRole('radio', { name: /^Site style/ });
const preset = (name: RegExp) =>
  fireEvent.click(
    within(screen.getByRole('radiogroup', { name: 'Preset' })).getByRole('radio', { name })
  );

beforeEach(() => localStorage.clear());

describe('NodeMapStyleSection', () => {
  it('follows the site style by default, and names the site preset', () => {
    show();
    expect(siteRadio()).toBeChecked();
    expect(screen.getByText("BlueBanquise. Follows the admin's changes.")).toBeInTheDocument();
    expect(
      screen.getByText('For you only, in this browser now, with your account later.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Preset' })).toBeNull();
  });

  it('says edited when the site style has edits', () => {
    show(EDITED_SITE);
    expect(
      screen.getByText("Colorblind-safe, edited by the admin. Follows the admin's changes.")
    ).toBeInTheDocument();
  });

  it('My own style starts from the site style', () => {
    show(EDITED_SITE);
    own();
    const presets = screen.getByRole('radiogroup', { name: 'Preset' });
    expect(within(presets).getByRole('radio', { name: /Colorblind-safe/ })).toBeChecked();
    expect(screen.getByText('Edited: 1 state')).toBeInTheDocument();
    // No own style is saved yet: the copy is waiting for Save.
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
  });

  it('Save without editing keeps a copy of the site style, which a new site style does not change', () => {
    show(EDITED_SITE);
    own();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByTestId('personal')).toHaveTextContent('colorblind');
    expect(screen.queryByText('Unsaved changes')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'admin changes the site' }));
    expect(screen.getByTestId('drawn')).toHaveTextContent(/^colorblind.*diamond/);
    expect(screen.getByTestId('personal')).toHaveTextContent('colorblind');
  });

  it('leaving for the Configuration tab with an unsaved own style asks first', () => {
    show();
    own();
    fireEvent.click(screen.getByRole('button', { name: 'go to Configuration' }));
    const ask = screen.getByRole('alertdialog', { name: 'Discard unsaved changes?' });
    fireEvent.click(within(ask).getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByRole('radio', { name: /^My own style/ })).toBeChecked();
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
  });

  it('with nothing unsaved, the Configuration tab opens at once', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'go to Configuration' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('Save keeps the own style, and the map follows it', () => {
    show();
    own();
    preset(/High contrast/);
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    // Not applied before Save.
    expect(screen.getByTestId('drawn')).toHaveTextContent(/^bluebanquise/);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByTestId('drawn')).toHaveTextContent(/^contrast/);
    expect(screen.getByTestId('personal')).toHaveTextContent('contrast');
    expect(screen.queryByText('Unsaved changes')).toBeNull();
  });

  it('Discard returns to the saved style', () => {
    show();
    own();
    preset(/High contrast/);
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(screen.queryByText('Unsaved changes')).toBeNull();
    // Nothing was saved: back to following the site.
    expect(siteRadio()).toBeChecked();
    expect(screen.getByTestId('personal')).toHaveTextContent('none');
  });

  it('an identical pair disables Save', () => {
    show();
    own();
    fireEvent.click(screen.getByRole('radio', { name: /^Slurm/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Mixed\b/ }));
    fireEvent.click(
      within(screen.getByRole('radiogroup', { name: 'Fill' })).getByRole('radio', { name: 'Solid' })
    );
    fireEvent.click(
      within(screen.getByRole('radiogroup', { name: 'Color' })).getByRole('radio', {
        name: 'Violet',
      })
    );
    expect(screen.getByRole('status').textContent).toContain('look the same');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('back to Site style asks, then drops the own style', () => {
    show();
    own();
    preset(/High contrast/);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(siteRadio());
    const dialog = screen.getByRole('alertdialog', { name: 'Drop your own style?' });
    expect(within(dialog).getByText('The maps go back to the site style.')).toBeInTheDocument();
    // Keep: nothing changes.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep my style' }));
    expect(screen.getByRole('radio', { name: /^My own style/ })).toBeChecked();
    expect(screen.getByTestId('personal')).toHaveTextContent('contrast');
    fireEvent.click(siteRadio());
    fireEvent.click(screen.getByRole('button', { name: 'Use the site style' }));
    expect(siteRadio()).toBeChecked();
    expect(screen.getByTestId('personal')).toHaveTextContent('none');
    expect(screen.getByTestId('drawn')).toHaveTextContent(/^bluebanquise/);
  });

  it("the admin's new site style does not change a person's own style, and Site style names the new preset", () => {
    show();
    own();
    preset(/High contrast/);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(screen.getByRole('button', { name: 'admin changes the site' }));
    expect(screen.getByTestId('personal')).toHaveTextContent('contrast');
    expect(screen.getByTestId('drawn')).toHaveTextContent(/^contrast/);
    expect(screen.getByText("Shapes only. Follows the admin's changes.")).toBeInTheDocument();
  });

  it('a viewer can choose their own style', () => {
    // The section reads no role: nothing gates it.
    show();
    own();
    preset(/Shapes only/);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByTestId('personal')).toHaveTextContent('shapes');
  });
});
