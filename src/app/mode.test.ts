import { describe, expect, it } from 'vitest';
import { readDemoLogin, readMode, readPlans, readTools } from './mode';

const pageWith = (name?: string, content = ''): Document => {
  const doc = document.implementation.createHTMLDocument('');
  if (name !== undefined) {
    const meta = doc.createElement('meta');
    meta.name = name;
    meta.content = content;
    doc.head.append(meta);
  }
  return doc;
};

describe('readMode', () => {
  it('no meta gives the demo', () => {
    expect(readMode(pageWith())).toBe('demo');
  });

  it('reads live', () => {
    expect(readMode(pageWith('bbui-mode', 'live'))).toBe('live');
  });

  it.each(['demo', '', 'LIVE', 'production'])('%j gives the demo', (content) => {
    expect(readMode(pageWith('bbui-mode', content))).toBe('demo');
  });
});

describe('readTools', () => {
  it.each([
    ['', []],
    ['loki', ['loki']],
    ['loki slurmrestd', ['loki', 'slurmrestd']],
    ['slurmrestd grafana', ['slurmrestd']],
  ])('%j gives %j', (content, tools) => {
    expect([...readTools(pageWith('bbui-tools', content))]).toEqual(tools);
  });

  it('no meta gives no tool', () => {
    expect(readTools(pageWith()).size).toBe(0);
  });
});

describe('readPlans', () => {
  it.each([
    ['yes', true],
    ['no', false],
    ['', false],
    ['YES', false],
  ])('%j gives %j', (content, plans) => {
    expect(readPlans(pageWith('bbui-plans', content))).toBe(plans);
  });

  it('no meta gives no plan', () => {
    expect(readPlans(pageWith())).toBe(false);
  });
});

describe('readDemoLogin', () => {
  it.each([
    ['yes', true],
    ['no', false],
    ['', false],
    ['YES', false],
  ])('%j gives %j', (content, login) => {
    expect(readDemoLogin(pageWith('bbui-demo-login', content))).toBe(login);
  });

  it('no meta gives no login page', () => {
    expect(readDemoLogin(pageWith())).toBe(false);
  });
});
