import { describe, expect, it } from 'vitest';
import type { PromQueryRangeResponse } from '../wire';
import { fromPromRange } from './metrics';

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
