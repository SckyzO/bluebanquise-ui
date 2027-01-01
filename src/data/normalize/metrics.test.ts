import { describe, expect, it } from 'vitest';
import type { PromQueryRangeResponse } from '../wire';
import {
  fromAlertsDay,
  fromPromRange,
  fromServicesDay,
  fromStorageFree,
  fromStorageUsed,
} from './metrics';

// The example of the Prometheus HTTP API documentation (GET /api/v1/query_range), with a NaN, a
// +Inf and a sample out of order added to the second series.
const answer: PromQueryRangeResponse = {
  status: 'success',
  data: {
    resultType: 'matrix',
    result: [
      {
        metric: { __name__: 'up', job: 'prometheus', instance: 'localhost:9090' },
        values: [
          [1435781430.781, '1'],
          [1435781445.781, '1'],
          [1435781460.781, '1'],
        ],
      },
      {
        metric: { __name__: 'up', job: 'node', instance: 'localhost:9091' },
        values: [
          [1435781460.781, '1'],
          [1435781430.781, '0'],
          [1435781445.781, 'NaN'],
          [1435781475.781, '+Inf'],
        ],
      },
    ],
  },
};

describe('fromPromRange', () => {
  it('gives one series per result, with times in ms and values as numbers', () => {
    const series = fromPromRange(answer);
    expect(series).toHaveLength(2);
    expect(series[0]).toEqual({
      name: 'up',
      points: [
        { t: 1435781430781, v: 1 },
        { t: 1435781445781, v: 1 },
        { t: 1435781460781, v: 1 },
      ],
    });
  });

  it('drops the NaN and +Inf points and sorts the rest by time', () => {
    expect(fromPromRange(answer)[1].points).toEqual([
      { t: 1435781430781, v: 0 },
      { t: 1435781460781, v: 1 },
    ]);
  });

  it('gives no series for an empty result, and an empty name for a series without __name__', () => {
    expect(
      fromPromRange({ status: 'success', data: { resultType: 'matrix', result: [] } })
    ).toEqual([]);
    const sum: PromQueryRangeResponse = {
      status: 'success',
      data: { resultType: 'matrix', result: [{ metric: {}, values: [[1, '2']] }] },
    };
    expect(fromPromRange(sum)).toEqual([{ name: '', points: [{ t: 1000, v: 2 }] }]);
  });
});

describe('fromAlertsDay', () => {
  const END = 1_798_005_931;
  const HOUR = 3600;
  type Result = PromQueryRangeResponse['data']['result'];
  const day = (result: Result) =>
    fromAlertsDay({ status: 'success', data: { resultType: 'matrix', result } }, END * 1000);

  it('has 24 hours up to the end, each empty until a point says something', () => {
    const hours = day([]);
    expect(hours).toHaveLength(24);
    expect(hours[0]).toEqual({ end: (END - 23 * HOUR) * 1000, counts: null });
    expect(hours[23]).toEqual({ end: END * 1000, counts: null });
  });

  it('is at zero for an hour with the series without labels alone', () => {
    const hours = day([
      { metric: { severity: 'critical' }, values: [[END, '5']] },
      {
        metric: {},
        values: [
          [END - HOUR, '0'],
          [END, '0'],
        ],
      },
    ]);
    expect(hours.slice(21).map((hour) => hour.counts)).toEqual([
      null,
      { critical: 0, warning: 0, info: 0 },
      { critical: 5, warning: 0, info: 0 },
    ]);
  });

  it('puts a severity where the alerts have it: none, or one it does not know, is a warning', () => {
    const [last] = day([
      { metric: { severity: 'warning' }, values: [[END, '1']] },
      { metric: { severity: 'page' }, values: [[END, '2']] },
      { metric: {}, values: [[END, '4']] },
      { metric: { severity: 'info' }, values: [[END, '8']] },
    ]).slice(-1);
    expect(last!.counts).toEqual({ critical: 0, warning: 7, info: 8 });
  });
});

describe('fromServicesDay', () => {
  const END = 1_798_005_931;
  const HALF_HOUR = 1800;
  type Result = PromQueryRangeResponse['data']['result'];
  const day = (result: Result) =>
    fromServicesDay({ status: 'success', data: { resultType: 'matrix', result } }, END * 1000);

  it('has the 48 half hours of each job up to the end, null for one with no point', () => {
    const { end, up } = day([
      {
        metric: { job: 'alertmanager' },
        values: [
          [END - 47 * HALF_HOUR, '1'],
          [END - HALF_HOUR, '0'],
          [END, '1'],
        ],
      },
      { metric: { job: 'prometheus_master' }, values: [[END, '1']] },
    ]);
    expect(end).toBe(END * 1000);
    expect([...up.keys()]).toEqual(['alertmanager', 'prometheus_master']);
    const alertmanager = up.get('alertmanager')!;
    expect(alertmanager).toHaveLength(48);
    expect([alertmanager[0], alertmanager[1], ...alertmanager.slice(-2)]).toEqual([
      true,
      null,
      false,
      true,
    ]);
  });

  it('has no job for an answer without a series', () => {
    expect(day([]).up.size).toBe(0);
  });
});

describe('the storage', () => {
  it('has no file system for a size of 0, and keeps one that has no value now', () => {
    const matrix = (mountpoint: string, values: [number, string][]) => ({
      metric: { mountpoint },
      values,
    });
    const use = fromStorageUsed(
      {
        status: 'success',
        data: {
          resultType: 'matrix',
          result: [
            matrix('/empty', [
              [3600, 'NaN'],
              [7200, 'NaN'],
            ]),
            matrix('/gone', [
              [3600, '0.4'],
              [7200, 'NaN'],
            ]),
            { metric: {}, values: [[7200, '0.2']] },
          ],
        },
      },
      7_200_000
    );
    expect(use).toEqual({
      end: 7_200_000,
      fileSystems: [
        { mountpoint: '/gone', points: [{ t: 3_600_000, v: 0.4 }] },
        { mountpoint: '', points: [{ t: 7_200_000, v: 0.2 }] },
      ],
    });
  });

  it('leaves out a number of bytes that is none', () => {
    const result = ['-5', 'NaN', '+Inf', '0'].map((v, i) => ({
      metric: { mountpoint: `/${i}` },
      value: [7200, v] as [number, string],
    }));
    const free = fromStorageFree({ status: 'success', data: { resultType: 'vector', result } });
    expect([...free]).toEqual([['/3', 0]]);
  });
});
