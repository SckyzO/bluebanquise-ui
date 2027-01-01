import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { servicesOf, type Service } from '../../data/services';
import { createSimulatorSource } from '../../sim';
import { ServicesDay } from './ServicesDay';

it('has a line for one service more', () => {
  const snapshot = createSimulatorSource().getSnapshot();
  const six = servicesOf(snapshot, { canRead: true, hasLoki: true });
  const thanos: Service = { ...six[3]!, name: 'Thanos' };
  render(
    <ServicesDay
      services={[...six, thanos]}
      absent={[]}
      snapshot={snapshot}
      jobs={{ supervision: null, alertmanager: null, prometheus: null, loki: null }}
      day={null}
      error={null}
    />
  );
  const rows = screen.getAllByRole('listitem').map((row) => row.textContent);
  expect(rows).toHaveLength(7);
  expect(rows[6]).toMatch(/^ThanosOK, \d+ s agoNo history: nothing measures it$/);
  expect(screen.getByText('All answer')).toBeVisible();
});
