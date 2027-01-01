import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  blocksSave,
  DEFAULT_NODE_MAP_STYLE,
  editedCount,
  type NodeMapStyle,
} from '../../../components/nodeMapStyle';
import { NodeMapStyleEditor } from './NodeMapStyleEditor';

function Harness({
  initial,
  onChange,
}: {
  initial: NodeMapStyle;
  onChange: (next: NodeMapStyle) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <NodeMapStyleEditor
      idPrefix="test"
      value={value}
      onChange={(next) => {
        onChange(next);
        setValue(next);
      }}
    />
  );
}

function renderEditor(initial: NodeMapStyle = DEFAULT_NODE_MAP_STYLE) {
  const onChange = vi.fn();
  render(<Harness initial={initial} onChange={onChange} />);
  return { onChange };
}

const slurm = () => fireEvent.click(screen.getByRole('radio', { name: /^Slurm/ }));
const layer = (name: string) => fireEvent.click(screen.getByRole('radio', { name }));
// The state's picker is named after its row, then the style in words.
const trigger = (state: string) => screen.getByRole('button', { name: new RegExp(`^${state}\\b`) });
const pick = (state: string, group: string, option: string) => {
  fireEvent.click(trigger(state));
  const radios = within(screen.getByRole('radiogroup', { name: group }));
  fireEvent.click(radios.getByRole('radio', { name: option }));
};
const status = () => screen.getByRole('status').textContent ?? '';

const EDITED_MIX: NodeMapStyle = {
  preset: 'bluebanquise',
  states: { slurm: { mix: { intent: 'neutral', fill: 'half', shape: 'diamond' } } },
};
const mixAs = (intent: 'info' | 'success'): NodeMapStyle => ({
  preset: 'bluebanquise',
  states: { slurm: { mix: { intent, fill: 'solid', shape: 'square' } } },
});
// Blue and violet look alike under a color deficiency, blue and the preset's green do not.
const VIOLET_ALLOC = { intent: 'violet', fill: 'solid', shape: 'square' } as const;

describe('NodeMapStyleEditor', () => {
  it('shows the four presets with the checked one', () => {
    renderEditor();
    const presets = screen.getByRole('radiogroup', { name: 'Preset' });
    expect(within(presets).getAllByRole('radio')).toHaveLength(4);
    expect(within(presets).getByRole('radio', { name: /BlueBanquise/ })).toBeChecked();
    expect(screen.queryByText(/^Edited: /)).toBeNull();
  });

  it('says what Unknown is, for a host whose last pass could check nothing too', () => {
    renderEditor();
    layer('Federated');
    expect(screen.getByText('No fresh result from a pack')).toBeInTheDocument();
    layer('Supervision');
    expect(screen.getByText('No fresh result of a probe')).toBeInTheDocument();
  });

  it('calls onChange with the edit and says Edited · preset: … on the row', () => {
    const { onChange } = renderEditor();
    slurm();
    expect(screen.getByText('Ready, no job running')).toBeInTheDocument();
    pick('Mixed', 'Shape', 'Diamond');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toEqual({
      preset: 'bluebanquise',
      states: { slurm: { mix: { intent: 'success', fill: 'half', shape: 'diamond' } } },
    });
    expect(screen.getByText('Edited · preset: Green, half, square')).toBeInTheDocument();
    expect(screen.getByText('Edited: 1 state')).toBeInTheDocument();
  });

  it('warns about a color-alone pair: banner, a sign on both rows, a sign on the layer', () => {
    renderEditor();
    slurm();
    pick('Mixed', 'Color', 'Teal');
    fireEvent.click(
      within(screen.getByRole('radiogroup', { name: 'Fill' })).getByRole('radio', { name: 'Solid' })
    );
    expect(status()).toBe(
      'Mixed and Allocated differ by color alone (teal and green, same fill and shape). Someone who does not see colors well tells them apart only in the tooltip. Give one of them another fill or shape.'
    );
    expect(status()).not.toContain('color deficiency');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getAllByText(/^Warning: .* by color alone$/)).toHaveLength(2);
    expect(screen.getByRole('radio', { name: /^Slurm.*Warning/ })).toBeInTheDocument();
    expect(blocksSave(mixAs('info'))).toBe(false);
  });

  it('adds the deficiency sentence when the two colors look alike', () => {
    const { slurm: edits } = mixAs('info').states;
    renderEditor({
      preset: 'bluebanquise',
      states: { slurm: { ...edits, alloc: VIOLET_ALLOC } },
    });
    slurm();
    expect(status()).toBe(
      'Mixed and Allocated differ by color alone (blue and violet, same fill and shape). Someone who does not see colors well tells them apart only in the tooltip. Give one of them another fill or shape. These colors also look alike for many people with a color deficiency.'
    );
  });

  it('shows a red banner for an identical pair, and blocksSave is true', () => {
    const style = mixAs('success');
    renderEditor(style);
    slurm();
    expect(status()).toBe(
      'Mixed and Allocated look the same (Green, solid, square). Nobody can tell them apart on the map. Change one of them to save.'
    );
    expect(screen.queryByRole('alert')).toBeNull();
    expect(blocksSave(style)).toBe(true);
    expect(blocksSave(DEFAULT_NODE_MAP_STYLE)).toBe(false);
  });

  it('keeps an empty status region in the page when there is nothing to say', () => {
    renderEditor();
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('lists several pairs in one sentence, the deficiency sentence once', () => {
    const base = (mix: 'teal' | 'info'): NodeMapStyle => ({
      preset: 'bluebanquise',
      states: {
        slurm: {
          mix: { intent: mix, fill: 'solid', shape: 'square' },
          alloc: VIOLET_ALLOC,
          down: { intent: 'danger', fill: 'hatched', shape: 'square' },
        },
      },
    });
    const { unmount } = render(<Harness initial={base('teal')} onChange={vi.fn()} />);
    slurm();
    const tail =
      ' Someone who does not see colors well tells them apart only in the tooltip. Give one of them another fill or shape.';
    expect(status()).toBe(
      `Mixed and Allocated; Drained and Down differ by color alone (teal and violet; amber and red, same fill and shape).${tail}`
    );
    unmount();
    render(<Harness initial={base('info')} onChange={vi.fn()} />);
    slurm();
    expect(status()).toBe(
      `Mixed and Allocated; Drained and Down differ by color alone (blue and violet; amber and red, same fill and shape).${tail} These colors also look alike for many people with a color deficiency.`
    );
  });

  it('lists several identical pairs in one sentence', () => {
    renderEditor({
      preset: 'bluebanquise',
      states: {
        slurm: {
          mix: { intent: 'success', fill: 'solid', shape: 'square' },
          drain: { intent: 'danger', fill: 'solid', shape: 'diamond' },
        },
      },
    });
    slurm();
    expect(status()).toBe(
      'Mixed and Allocated; Drained and Down look the same (Green, solid, square; Red, solid, diamond). Nobody can tell them apart on the map. Change one of them to save.'
    );
  });

  it('puts the warning of a row in the description of its picker', () => {
    renderEditor(mixAs('success'));
    slurm();
    expect(trigger('Mixed')).toHaveAccessibleDescription(
      /Warning: Mixed and Allocated look the same/
    );
    expect(trigger('Idle')).not.toHaveAccessibleDescription(/Warning/);
  });

  it('puts the focus back where the pressed reset was', () => {
    const style: NodeMapStyle = {
      preset: 'bluebanquise',
      states: {
        slurm: {
          mix: { intent: 'neutral', fill: 'half', shape: 'diamond' },
          drain: { intent: 'pink', fill: 'hatched', shape: 'square' },
        },
      },
    };
    renderEditor(style);
    slurm();
    fireEvent.click(screen.getByRole('button', { name: 'Reset Mixed to the preset' }));
    expect(trigger('Mixed')).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Reset Slurm to the preset' }));
    expect(screen.getByRole('radio', { name: /^Slurm/ })).toHaveFocus();
  });

  it('holds the count of edits and Reset all in the card of the preset, outside its radio', () => {
    renderEditor(EDITED_MIX);
    const radio = screen.getByRole('radio', { name: 'BlueBanquise' });
    const card = within(radio.parentElement!);
    expect(card.getAllByRole('radio')).toEqual([radio]);
    expect(card.getByText('Edited: 1 state')).toBeInTheDocument();
    expect(radio).not.toContainElement(card.getByRole('button', { name: 'Reset all' }));
  });

  it('puts the sign of a warning beside the name of its state', () => {
    renderEditor(mixAs('success'));
    slurm();
    const sign = (state: string) =>
      screen.getByText(state, { selector: 'span' }).querySelector('svg');
    expect(sign('Mixed')).not.toBeNull();
    expect(sign('Idle')).toBeNull();
    // The sign is drawn only: the name of the row stays its state's.
    expect(trigger('Mixed')).toHaveAccessibleName(/^Mixed (?!Warning)/);
  });

  it('puts the focus on the preset picker after Reset all', () => {
    renderEditor(EDITED_MIX);
    fireEvent.click(screen.getByRole('button', { name: 'Reset all' }));
    expect(screen.getByRole('radio', { name: /BlueBanquise/ })).toHaveFocus();
  });

  it('resets one state, then a layer, then everything', () => {
    const style: NodeMapStyle = {
      preset: 'bluebanquise',
      states: {
        slurm: {
          mix: { intent: 'neutral', fill: 'half', shape: 'diamond' },
          drain: { intent: 'pink', fill: 'hatched', shape: 'square' },
        },
        power: { off: { intent: 'pink', fill: 'hollow', shape: 'square' } },
      },
    };
    const { onChange } = renderEditor(style);
    slurm();
    fireEvent.click(screen.getByRole('button', { name: 'Reset Mixed to the preset' }));
    expect(onChange).toHaveBeenLastCalledWith({
      preset: 'bluebanquise',
      states: { slurm: { drain: style.states.slurm?.drain }, power: style.states.power },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Reset Slurm to the preset' }));
    expect(onChange).toHaveBeenLastCalledWith({
      preset: 'bluebanquise',
      states: { power: style.states.power },
    });
    expect(screen.queryByRole('button', { name: 'Reset Slurm to the preset' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Reset all' }));
    expect(onChange).toHaveBeenLastCalledWith({ preset: 'bluebanquise', states: {} });
    expect(screen.queryByRole('button', { name: 'Reset all' })).toBeNull();
  });

  it('asks before a preset switch that drops edits; Keep keeps them, Switch drops them', () => {
    const style: NodeMapStyle = {
      preset: 'bluebanquise',
      states: {
        slurm: {
          mix: { intent: 'neutral', fill: 'half', shape: 'diamond' },
          drain: { intent: 'pink', fill: 'hatched', shape: 'square' },
        },
        power: { off: { intent: 'pink', fill: 'hollow', shape: 'square' } },
      },
    };
    expect(editedCount(style)).toBe(3);
    const { onChange } = renderEditor(style);
    fireEvent.click(screen.getByRole('radio', { name: /Colorblind-safe/ }));
    const dialog = screen.getByRole('alertdialog', { name: 'Switch to Colorblind-safe?' });
    expect(dialog).toHaveTextContent(
      'Your 3 edited states go back to its styles. Nothing is saved until you press Save.'
    );
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep BlueBanquise' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByRole('radio', { name: /BlueBanquise/ })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: /Colorblind-safe/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Switch' }));
    expect(onChange).toHaveBeenCalledWith({ preset: 'colorblind', states: {} });
    expect(screen.getByRole('radio', { name: /Colorblind-safe/ })).toBeChecked();
  });

  it('says one edited state in the singular in the dialog', () => {
    renderEditor(EDITED_MIX);
    fireEvent.click(screen.getByRole('radio', { name: /High contrast/ }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent(
      'Your 1 edited state goes back to its styles. Nothing is saved until you press Save.'
    );
  });

  it('does not ask for a preset switch without edits', () => {
    const { onChange } = renderEditor();
    fireEvent.click(screen.getByRole('radio', { name: /Shapes only/ }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(onChange).toHaveBeenCalledWith({ preset: 'shapes', states: {} });
  });

  it('says on the federated layer that the red dot stays', () => {
    renderEditor();
    slurm();
    expect(screen.queryByText(/red dot/)).toBeNull();
    layer('Federated');
    expect(
      screen.getByText(
        'The red dot of an error under maintenance stays as it is: it sits on top of any state.'
      )
    ).toBeInTheDocument();
  });

  it('calls it a diamond with another style, as the map draws it there', () => {
    renderEditor({ preset: 'colorblind', states: {} });
    layer('Federated');
    expect(
      screen.getByText(/^The small diamond of an error under maintenance/)
    ).toBeInTheDocument();
  });

  it('draws the preview of the layer it edits', () => {
    renderEditor();
    expect(screen.getByRole('heading', { name: 'Preview' })).toBeInTheDocument();
    expect(screen.getByLabelText('Preview of the Slurm layer')).toBeInTheDocument();
    layer('Power');
    expect(screen.getByLabelText('Preview of the Power layer')).toBeInTheDocument();
  });
});
