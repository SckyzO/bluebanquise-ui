import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PreferencesProvider } from '../../app/PreferencesProvider';
import { usePreferences } from '../../app/preferencesContext';
import { RoleContext, roleValue, type Role } from '../../app/role';
import { CAN_ALL } from '../../data/fixtures/can';
import { useNodeMapStyle } from '../../app/useNodeMapStyle';
import type { NodeMapStyle } from '../../components/nodeMapStyle';
import { ConfigContext, DEFAULT_CONFIG } from '../../config';
import { Profile } from '../Profile';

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

// Another tab writing the preference: a write that does not come from the section.
function OtherTab() {
  const { setPreference } = usePreferences();
  return (
    <>
      <button type="button" onClick={() => setPreference('nodeMapStyle', SHAPES)}>
        another tab saves
      </button>
      <button type="button" onClick={() => setPreference('nodeMapStyle', null)}>
        another tab drops
      </button>
    </>
  );
}

function Harness({ site, role }: { site: NodeMapStyle; role: Role }) {
  const [current, setCurrent] = useState(site);
  const router = useState(() =>
    createMemoryRouter(
      [
        {
          path: '/profile',
          // The page owns the draft and its Save.
          element: (
            <>
              <Profile />
              <Probe />
              <OtherTab />
              <button type="button" onClick={() => setCurrent(SHAPES)}>
                admin changes the site
              </button>
            </>
          ),
        },
      ],
      { initialEntries: ['/profile?tab=node-map'] }
    )
  )[0];
  return (
    <RoleContext value={roleValue({ user: 'jdoe', role }, CAN_ALL, () => {})}>
      <ConfigContext
        value={{ config: { ...DEFAULT_CONFIG, nodeMapStyle: current }, warning: null }}
      >
        <PreferencesProvider>
          <RouterProvider router={router} useTransitions={false} />
        </PreferencesProvider>
      </ConfigContext>
    </RoleContext>
  );
}

const show = (site: NodeMapStyle = DEFAULT_CONFIG.nodeMapStyle, role: Role = 'admin') =>
  render(<Harness site={site} role={role} />);
const own = () => fireEvent.click(screen.getByRole('radio', { name: /^My own style/ }));
const siteRadio = () => screen.getByRole('radio', { name: /^Site style/ });
const preset = (name: RegExp) =>
  fireEvent.click(
    within(screen.getByRole('radiogroup', { name: 'Preset' })).getByRole('radio', { name })
  );

const bar = () => screen.queryByRole('region', { name: 'Unsaved changes' });
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
const mixedAsAllocated = () => {
  fireEvent.click(screen.getByRole('radio', { name: /^Slurm/ }));
  fireEvent.click(screen.getByRole('button', { name: /^Mixed\b/ }));
  fireEvent.click(
    within(screen.getByRole('radiogroup', { name: 'Fill' })).getByRole('radio', { name: 'Solid' })
  );
};

// jsdom has no scrollIntoView, which the tab list calls.
const realScrollIntoView = Element.prototype.scrollIntoView;
beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
});
afterEach(() => {
  Element.prototype.scrollIntoView = realScrollIntoView;
});

describe('NodeMapStyleSection', () => {
  it('follows the site style by default, and names the site preset', () => {
    show();
    expect(siteRadio()).toBeChecked();
    expect(screen.getByText("BlueBanquise. Follows the admin's changes.")).toBeInTheDocument();
    expect(
      screen.getByText('For you only, in this browser now, with your account later')
    ).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Preset' })).toBeNull();
  });

  it('says edited when the site style has edits', () => {
    show(EDITED_SITE);
    expect(
      screen.getByText("Colorblind-safe, edited by the admin. Follows the admin's changes.")
    ).toBeInTheDocument();
  });

  it('shows what the site style is, layer by layer, with nothing to change', () => {
    show(EDITED_SITE);
    const preview = () => screen.getByRole('region', { name: 'Preview' });
    // Without the ids, which React numbers anew.
    const look = () => preview().innerHTML.replace(/_r_\w+_/g, '');
    const drawn = look();
    fireEvent.click(screen.getByRole('radio', { name: 'Power' }));
    expect(within(preview()).getByText('Node map, Power layer')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Slurm' }));
    // The site's own look, as one's own style starts from it.
    own();
    expect(look()).toBe(drawn);
  });

  it("the preview of the site style follows the admin's changes", () => {
    show(EDITED_SITE);
    const drawn = screen.getByRole('region', { name: 'Preview' }).innerHTML;
    fireEvent.click(screen.getByRole('button', { name: 'admin changes the site' }));
    expect(screen.getByRole('region', { name: 'Preview' }).innerHTML).not.toBe(drawn);
  });

  it('My own style starts from the site style', () => {
    show(EDITED_SITE);
    own();
    const presets = screen.getByRole('radiogroup', { name: 'Preset' });
    expect(within(presets).getByRole('radio', { name: /Colorblind-safe/ })).toBeChecked();
    expect(screen.getByText('Edited: 1 state')).toBeInTheDocument();
    // No own style is saved yet: the copy is waiting for Save.
    expect(bar()).toBeInTheDocument();
  });

  it('Save without editing keeps a copy of the site style, which a new site style does not change', () => {
    show(EDITED_SITE);
    own();
    save();
    expect(screen.getByTestId('personal')).toHaveTextContent('colorblind');
    expect(bar()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'admin changes the site' }));
    expect(screen.getByTestId('drawn')).toHaveTextContent(/^colorblind.*diamond/);
    expect(screen.getByTestId('personal')).toHaveTextContent('colorblind');
  });

  it('the bar counts the choice of an own style, another preset and each state edited', () => {
    show();
    expect(bar()).toBeNull();
    own();
    expect(bar()).toHaveTextContent('1 change not saved, on Node map');
    preset(/High contrast/);
    expect(bar()).toHaveTextContent('2 changes not saved, on Node map');
    save();
    expect(bar()).toBeNull();
    preset(/Shapes only/);
    expect(bar()).toHaveTextContent('1 change not saved, on Node map');
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    // One state, edited twice.
    fireEvent.click(screen.getByRole('button', { name: /^Mixed\b/ }));
    for (const shape of ['Diamond', 'Circle'])
      fireEvent.click(
        within(screen.getByRole('radiogroup', { name: 'Shape' })).getByRole('radio', {
          name: shape,
        })
      );
    expect(bar()).toHaveTextContent('1 change not saved, on Node map');
  });

  it('the bar stays on the other tabs, and its Save there keeps the focus on the page', () => {
    show();
    own();
    preset(/High contrast/);
    fireEvent.click(screen.getByRole('tab', { name: 'Account' }));
    expect(bar()).toHaveTextContent('2 changes not saved, on Node map');
    save();
    expect(bar()).toBeNull();
    expect(screen.getByTestId('personal')).toHaveTextContent('contrast');
    expect(screen.getByRole('tab', { name: 'Account' })).toHaveFocus();
  });

  it('a blocked Save on another tab opens Node map, with the focus on the checked choice', () => {
    show();
    own();
    mixedAsAllocated();
    fireEvent.click(screen.getByRole('tab', { name: 'Account' }));
    save();
    expect(screen.getByRole('radio', { name: /^My own style/ })).toHaveFocus();
    expect(screen.getByTestId('personal')).toHaveTextContent('none');
  });

  it('Save keeps the own style, and the map follows it', () => {
    show();
    own();
    preset(/High contrast/);
    expect(bar()).toBeInTheDocument();
    // Not applied before Save.
    expect(screen.getByTestId('drawn')).toHaveTextContent(/^bluebanquise/);
    save();
    expect(screen.getByTestId('drawn')).toHaveTextContent(/^contrast/);
    expect(screen.getByTestId('personal')).toHaveTextContent('contrast');
    expect(bar()).toBeNull();
  });

  it('Discard returns to the saved style', () => {
    show();
    own();
    preset(/High contrast/);
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(bar()).toBeNull();
    // Nothing was saved: back to following the site.
    expect(siteRadio()).toBeChecked();
    expect(screen.getByTestId('personal')).toHaveTextContent('none');
  });

  it('an identical pair blocks Save, and the bar says why', () => {
    show();
    own();
    mixedAsAllocated();
    expect(screen.getByRole('status').textContent).toContain('look the same');
    const reason = 'Two node map states look the same: change one of them to save.';
    expect(bar()).toHaveTextContent(reason);
    expect(screen.getByRole('button', { name: 'Save changes' })).toHaveAccessibleDescription(
      reason
    );
    save();
    expect(screen.getByTestId('personal')).toHaveTextContent('none');
    expect(bar()).toBeInTheDocument();
  });

  it('back to Site style asks, then drops the own style', () => {
    show();
    own();
    preset(/High contrast/);
    save();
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
    save();
    fireEvent.click(screen.getByRole('button', { name: 'admin changes the site' }));
    expect(screen.getByTestId('personal')).toHaveTextContent('contrast');
    expect(screen.getByTestId('drawn')).toHaveTextContent(/^contrast/);
    expect(screen.getByText("Shapes only. Follows the admin's changes.")).toBeInTheDocument();
  });

  it('a viewer can choose their own style', () => {
    // The section reads no role: nothing gates it.
    show(undefined, 'viewer');
    expect(screen.getByRole('heading', { name: 'Node map style' })).toBeInTheDocument();
    own();
    expect(screen.getByRole('radiogroup', { name: 'Preset' })).toBeInTheDocument();
    preset(/Shapes only/);
    save();
    expect(screen.getByTestId('personal')).toHaveTextContent('shapes');
  });

  it('Site style asks before dropping an unsaved draft, with no own style saved', () => {
    show();
    own();
    preset(/High contrast/);
    fireEvent.click(siteRadio());
    const dialog = screen.getByRole('alertdialog', { name: 'Drop your own style?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep my style' }));
    expect(screen.getByRole('radio', { name: /^My own style/ })).toBeChecked();
    expect(bar()).toBeInTheDocument();
    fireEvent.click(siteRadio());
    fireEvent.click(screen.getByRole('button', { name: 'Use the site style' }));
    expect(siteRadio()).toBeChecked();
    expect(bar()).toBeNull();
    expect(screen.getByTestId('personal')).toHaveTextContent('none');
  });

  it('Site style asks nothing right after picking My own style, before any edit', () => {
    show();
    own();
    fireEvent.click(siteRadio());
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(siteRadio()).toBeChecked();
  });

  it('Save and Discard put the focus on the checked radio', () => {
    show();
    own();
    preset(/High contrast/);
    save();
    expect(screen.getByRole('radio', { name: /^My own style/ })).toHaveFocus();
    preset(/Shapes only/);
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(screen.getByRole('radio', { name: /^My own style/ })).toHaveFocus();
  });

  it('Discard with nothing saved focuses Site style', () => {
    show();
    own();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(siteRadio()).toHaveFocus();
  });

  it('follows another tab: its saved own style, then its drop', () => {
    show();
    expect(siteRadio()).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'another tab saves' }));
    expect(screen.getByRole('radio', { name: /^My own style/ })).toBeChecked();
    expect(
      within(screen.getByRole('radiogroup', { name: 'Preset' })).getByRole('radio', {
        name: /Shapes only/,
      })
    ).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'another tab drops' }));
    expect(siteRadio()).toBeChecked();
  });

  it('keeps an unsaved draft when another tab writes', () => {
    show();
    own();
    preset(/High contrast/);
    fireEvent.click(screen.getByRole('button', { name: 'another tab saves' }));
    expect(bar()).toBeInTheDocument();
    expect(
      within(screen.getByRole('radiogroup', { name: 'Preset' })).getByRole('radio', {
        name: /High contrast/,
      })
    ).toBeChecked();
  });
});
