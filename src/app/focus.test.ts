import { afterEach, describe, expect, it } from 'vitest';
import { focusIfLost, focusIsLost } from './focus';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('focusIsLost', () => {
  it('is true when nothing has the focus', () => {
    expect(focusIsLost()).toBe(true);
  });

  it('is true for a disabled element and for one in an inert subtree', () => {
    document.body.innerHTML = '<button id="b">B</button><div inert><button id="i">I</button></div>';
    const b = document.getElementById('b') as HTMLButtonElement;
    b.focus();
    expect(focusIsLost()).toBe(false);
    b.disabled = true;
    expect(focusIsLost()).toBe(true);
    b.disabled = false;
    document.getElementById('i')?.focus();
    expect(focusIsLost()).toBe(true);
  });

  it('is false for a live element, which focusIfLost leaves alone', () => {
    document.body.innerHTML = '<main><h1>Page</h1></main><button id="b">B</button>';
    document.getElementById('b')?.focus();
    focusIfLost();
    expect(document.activeElement?.id).toBe('b');
  });

  it('is what focusIfLost moves to the heading on', () => {
    document.body.innerHTML = '<main><h1>Page</h1></main>';
    focusIfLost();
    expect(document.activeElement?.tagName).toBe('H1');
  });
});
