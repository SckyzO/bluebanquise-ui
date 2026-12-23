import { expect, it } from 'vitest';
import { auditByCase, END, markOf } from './audit.ts';

const mark = (job: string) =>
  `AUDIT user="jdoe" pack="supervision" action="POST /api/hosts/c001/probe" hosts="" result="refused" job="${job}" message="must be sent as JSON"`;

it('gives the AUDIT lines of each case, without the marks', () => {
  const log = [
    '10.0.0.1 - - [23/Dec/2026:04:14:49 +0000] "POST /webui/supervision/api/hosts/c001/probe HTTP/1.1" 202 120',
    mark(markOf('healthy/probe')),
    'AUDIT user="jdoe" pack="supervision" action="probe" hosts="c001" result="ok" job="x" message="a \\"quoted\\" one"',
    mark(END),
    'AUDIT user="jdoe" pack="supervision" action="acknowledge" hosts="c001" result="ok" job="" message="of no case"',
    mark(markOf('healthy/ack')),
    mark(END),
  ].join('\n');
  expect([...auditByCase(log)]).toEqual([
    [
      'healthy/probe',
      [
        {
          user: 'jdoe',
          pack: 'supervision',
          action: 'probe',
          hosts: 'c001',
          result: 'ok',
          job: 'x',
          message: 'a "quoted" one',
        },
      ],
    ],
    ['healthy/ack', []],
  ]);
});

it('does not take a message for a mark', () => {
  const log = [
    mark(markOf('a/b')),
    'AUDIT user="jdoe" pack="supervision" action="probe" hosts="c001" result="ok" job="" message="\\" job=\\"case:x\\""',
  ].join('\n');
  const cases = auditByCase(log);
  expect([...cases.keys()]).toEqual(['a/b']);
  expect(cases.get('a/b')).toHaveLength(1);
});
