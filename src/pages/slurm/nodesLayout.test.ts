import { describe, expect, it } from 'vitest';
import { DEFAULT_MAPS } from '../../config';
import { offeredNodes, startNodes } from './nodesLayout';

const ALL = ['table', 'tiles', 'map'];

describe('the views of the nodes', () => {
  it.each([
    [20, ALL],
    [60, ALL],
    [61, ALL],
    [200, ALL],
    [201, ['map']],
  ])('at %i hosts', (hosts, offered) => {
    expect(offeredNodes(hosts)).toEqual(offered);
  });

  it.each([
    [20, 'auto', 'table'],
    [60, 'auto', 'table'],
    [61, 'auto', 'map'],
    [200, 'auto', 'map'],
    [201, 'auto', 'map'],
    [200, 'table', 'table'],
    [201, 'table', 'map'],
    [201, 'tiles', 'map'],
    [20, 'map', 'map'],
    [20, 'tiles', 'tiles'],
  ] as const)('at %i hosts with %s, starts with %s', (hosts, nodesLayout, view) => {
    expect(startNodes(hosts, { nodesLayout }, DEFAULT_MAPS)).toBe(view);
  });

  it("follows the site's own number of hosts with a tile each", () => {
    expect(startNodes(100, { nodesLayout: 'auto' }, { ...DEFAULT_MAPS, hostsMax: 120 })).toBe(
      'table'
    );
    expect(startNodes(20, { nodesLayout: 'auto' }, { ...DEFAULT_MAPS, hostsMax: 0 })).toBe('map');
  });
});
