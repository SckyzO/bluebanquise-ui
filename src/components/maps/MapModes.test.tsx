import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { MapModes } from './MapModes';

it('offers the modes it is given, and says which one is chosen', () => {
  const onChange = vi.fn();
  render(<MapModes modes={['marks', 'racks', 'bars']} value="racks" onChange={onChange} />);
  const group = screen.getByRole('radiogroup', { name: 'Map view' });
  expect(
    within(group)
      .getAllByRole('radio')
      .map((radio) => radio.textContent)
  ).toEqual(['Marks', 'Racks', 'Bars']);
  expect(within(group).getByRole('radio', { name: 'Racks' })).toBeChecked();
  fireEvent.click(within(group).getByRole('radio', { name: 'Bars' }));
  expect(onChange).toHaveBeenCalledWith('bars');
});

it('is not there with a single mode', () => {
  const { container } = render(<MapModes modes={['marks']} value="marks" onChange={vi.fn()} />);
  expect(container).toBeEmptyDOMElement();
});
