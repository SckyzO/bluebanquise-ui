import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScrollRegion } from './ScrollRegion';

// jsdom lays nothing out: each test gives the region its height and its content theirs, and
// fires the ResizeObserver the region watches both with.
const size = { content: 0, client: 0 };
let resize = () => {};

beforeEach(() => {
  const isRegion = (el: Element | null) => el?.getAttribute('role') === 'region';
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
    this: HTMLElement
  ) {
    return isRegion(this.parentElement) ? size.content : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (
    this: HTMLElement
  ) {
    return isRegion(this) ? size.client : 0;
  });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const region = () => screen.getByRole('region', { name: 'Feed, scrollable' });

describe('ScrollRegion', () => {
  it('is no tab stop while its content fits', () => {
    Object.assign(size, { content: 200, client: 200 });
    render(<ScrollRegion label="Feed, scrollable">rows</ScrollRegion>);
    expect(region()).not.toHaveAttribute('tabindex');
  });

  it('is a tab stop while its content overflows, so the keyboard can scroll it', () => {
    Object.assign(size, { content: 600, client: 200 });
    render(<ScrollRegion label="Feed, scrollable">rows</ScrollRegion>);
    expect(region()).toHaveAttribute('tabindex', '0');
  });

  it('follows its size: a tab stop once it overflows, none once it fits again', () => {
    Object.assign(size, { content: 200, client: 200 });
    render(<ScrollRegion label="Feed, scrollable">rows</ScrollRegion>);
    expect(region()).not.toHaveAttribute('tabindex');

    Object.assign(size, { content: 600 });
    act(() => resize());
    expect(region()).toHaveAttribute('tabindex', '0');

    Object.assign(size, { client: 600 });
    act(() => resize());
    expect(region()).not.toHaveAttribute('tabindex');
  });
});
