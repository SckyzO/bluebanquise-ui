import { describe, expect, it } from 'vitest';
import { alertView, clockLine, duration, healthView, notificationView, viewName } from './view.js';
import type { HealthReport, StepAlertState } from './view.js';

const at = (h: number, m: number, s: number) => Date.UTC(2026, 11, 21, h, m, s);

describe('viewName', () => {
  it.each([
    ['/webui/bbui/', 'Overview'],
    ['/webui/bbui/hosts/g042', 'g042'],
    ['/webui/bbui/alerts', 'Alerts'],
    ['/webui/bbui/slurm', 'Slurm'],
    ['/webui/bbui/operations', 'Operations'],
    ['/webui/bbui/operations?tab=planned', 'Operations'],
    ['/webui/bbui/operations?stage=maintenance', 'Operations'],
    ['/webui/bbui/racks/r05', '/racks/r05'],
  ])('%s gives %s', (view, name) => {
    expect(viewName(view)).toBe(name);
  });
});

describe('duration', () => {
  it.each([
    [10, '10 s'],
    [60, '1 min'],
    [90, '1 min 30 s'],
    [300, '5 min'],
  ])('%d s gives %s', (seconds, text) => {
    expect(duration(seconds)).toBe(text);
  });
});

describe('alertView', () => {
  const alert = (over: Partial<StepAlertState>): StepAlertState => ({
    name: 'DemoGPUXidError',
    hosts: 'g042',
    for_s: 10,
    total: 1,
    pending: 0,
    firing: 0,
    left_s: null,
    error: null,
    ...over,
  });

  it('gives the error, with the unknown tone, when Prometheus did not say', () => {
    expect(
      alertView(alert({ for_s: null, error: 'Prometheus did not answer: timed out after 2000 ms' }))
    ).toEqual({
      tone: 'unknown',
      text: 'Prometheus did not answer: timed out after 2000 ms',
      detail: '',
      bar: null,
    });
  });

  it('says firing, with no count, when its one host fires', () => {
    expect(alertView(alert({ firing: 1 }))).toEqual({
      tone: 'firing',
      text: 'DemoGPUXidError firing',
      detail: '',
      bar: null,
    });
  });

  it('says firing on all its hosts when every one fires', () => {
    expect(
      alertView(alert({ name: 'DemoHostDown', hosts: 'c[129-160]', total: 32, firing: 32 }))
    ).toEqual({
      tone: 'firing',
      text: 'DemoHostDown firing',
      detail: 'on all 32 hosts',
      bar: null,
    });
  });

  it('counts down a pending alert, with the bar of the time gone', () => {
    expect(alertView(alert({ pending: 1, left_s: 4 }))).toEqual({
      tone: 'pending',
      text: 'DemoGPUXidError pending in Prometheus',
      detail: 'for 10 s · 4 s left',
      bar: 0.6,
    });
  });

  it('says about to fire at 0 s left, with the bar full', () => {
    expect(alertView(alert({ pending: 1, left_s: 0 }))).toEqual({
      tone: 'pending',
      text: 'DemoGPUXidError pending in Prometheus',
      detail: 'for 10 s · about to fire',
      bar: 1,
    });
  });

  it('gives the counts of a pending alert on several hosts, and its for in minutes', () => {
    expect(
      alertView(
        alert({
          name: 'HostSystemReboot',
          hosts: 'c[129-160]',
          for_s: 60,
          total: 32,
          pending: 29,
          firing: 3,
          left_s: 45,
        })
      )
    ).toEqual({
      tone: 'pending',
      text: 'HostSystemReboot pending in Prometheus',
      detail: 'for 1 min · 45 s left · 3 firing, 29 pending of 32',
      bar: 0.25,
    });
  });

  it('keeps the bar within 0 and 1', () => {
    expect(alertView(alert({ pending: 1, left_s: 15 })).bar).toBe(0);
  });

  it('says on how many hosts it fires when only some do', () => {
    expect(
      alertView(alert({ name: 'DemoHostDown', hosts: 'c[129-160]', total: 32, firing: 5 }))
    ).toEqual({
      tone: 'firing',
      text: 'DemoHostDown firing',
      detail: 'on 5 of 32 hosts',
      bar: null,
    });
  });

  it('says not active yet when it neither fires nor waits', () => {
    expect(alertView(alert({}))).toEqual({
      tone: 'idle',
      text: 'DemoGPUXidError not active yet',
      detail: '',
      bar: null,
    });
  });
});

describe('notificationView', () => {
  it('says none yet with no notification', () => {
    expect(notificationView(undefined)).toEqual({ status: 'none', text: 'None yet', time: '' });
  });

  it('gives the status, the alert, its host, the count and the UTC time', () => {
    expect(
      notificationView({
        received_at: at(14, 30, 7),
        notification: {
          status: 'firing',
          alerts: [{}],
          groupLabels: { alertname: 'DemoGPUThermalThrottling' },
          commonLabels: {
            alertname: 'DemoGPUThermalThrottling',
            host: 'g042',
            severity: 'warning',
          },
        },
      })
    ).toEqual({
      status: 'firing',
      text: 'DemoGPUThermalThrottling · g042 · 1 alert',
      time: '14:30:07',
    });
  });

  it('takes the group alertname and the common rack when the alerts share no host', () => {
    expect(
      notificationView({
        received_at: at(9, 5, 0),
        notification: {
          status: 'resolved',
          alerts: Array.from({ length: 32 }, () => ({})),
          groupLabels: { alertname: 'DemoHostDown' },
          commonLabels: { rack: 'r05', severity: 'critical' },
        },
      })
    ).toEqual({
      status: 'resolved',
      text: 'DemoHostDown · rack r05 · 32 alerts',
      time: '09:05:00',
    });
  });

  it('leaves out where when the alerts share neither host nor rack', () => {
    expect(
      notificationView({
        received_at: at(0, 0, 1),
        notification: {
          status: 'firing',
          alerts: [{}, {}],
          groupLabels: {},
          commonLabels: { alertname: 'DemoBMCDown' },
        },
      }).text
    ).toBe('DemoBMCDown · 2 alerts');
  });
});

describe('clockLine', () => {
  it('gives the world clock in UTC and the lag', () => {
    expect(clockLine(at(14, 32, 7), 12)).toBe('14:32:07 UTC · lag 12 ms');
  });
});

describe('healthView', () => {
  const NAMES = ['site', 'prometheus', 'targets', 'rules', 'alertmanager', 'loki', 'logs', 'alloy'];
  const report = (failing: string | null): HealthReport => ({
    ok: failing === null,
    parts: NAMES.map((name) => ({
      name,
      ok: name !== failing,
      detail: name === failing ? 'not ready: 503' : 'ready',
    })),
  });

  it('says healthy, with one light per part', () => {
    const view = healthView(report(null));
    expect(view.word).toBe('Healthy');
    expect(view.tone).toBe('ok');
    expect(view.lights).toHaveLength(8);
    expect(view.lights[1]).toEqual({ ok: true, title: 'prometheus: ready' });
  });

  it('says not healthy, with the failing part lit as such', () => {
    const view = healthView(report('loki'));
    expect(view.word).toBe('Not healthy');
    expect(view.tone).toBe('err');
    expect(view.lights[5]).toEqual({ ok: false, title: 'loki: not ready: 503' });
  });

  it('says no answer, with no light, when there is no report', () => {
    expect(healthView(null)).toEqual({ word: 'No answer', tone: 'unknown', lights: [] });
  });
});
