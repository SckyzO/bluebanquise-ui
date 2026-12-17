import { describe, expect, it } from 'vitest';
import { readBasePath, routerBasename } from './basePath';

const pageWith = (content?: string): Document => {
  const doc = document.implementation.createHTMLDocument('');
  if (content !== undefined) {
    const meta = doc.createElement('meta');
    meta.name = 'bbui-base-path';
    meta.content = content;
    doc.head.append(meta);
  }
  return doc;
};

describe('readBasePath', () => {
  it('no meta gives the root', () => {
    expect(readBasePath(pageWith())).toBe('/');
  });

  it('reads a sub-path', () => {
    expect(readBasePath(pageWith('/webui/bbui/'))).toBe('/webui/bbui/');
  });

  it('refuses a value that is not a path', () => {
    expect(readBasePath(pageWith('javascript:alert(1)'))).toBe('/');
  });

  it('refuses a path with no trailing slash', () => {
    expect(readBasePath(pageWith('/webui/bbui'))).toBe('/');
  });
});

describe('routerBasename', () => {
  it('keeps the root', () => {
    expect(routerBasename('/')).toBe('/');
  });

  it('drops the trailing slash', () => {
    expect(routerBasename('/webui/bbui/')).toBe('/webui/bbui');
  });
});
