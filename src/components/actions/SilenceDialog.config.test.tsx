import { render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ConfigContext, validateConfig } from '../../config';
import { dialogSource, itemOf } from './fixtures/dialog';
import { SilenceDialog } from './SilenceDialog';

it('names the host-down alert of the configuration among what still notifies', () => {
  const { config } = validateConfig({ alerts: { hostDown: 'alertname="HostGone"' } });
  render(
    dialogSource().wrap(
      <ConfigContext value={{ config, warning: null }}>
        <SilenceDialog
          item={itemOf('silence', ['c301'])}
          alertname="HostHighTemperature"
          context={null}
          prefill=""
          onClose={vi.fn()}
        />
      </ConfigContext>
    )
  );
  const impact = within(screen.getByRole('list', { name: 'Impact' }));
  expect(
    impact.getByText('HostGone and the other alerts on this node still notify.')
  ).toBeInTheDocument();
});
