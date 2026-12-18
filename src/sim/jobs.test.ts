import { describe, expect, it } from 'vitest';
import { audit } from './jobs';
import { createWorld } from './world';

describe('audit', () => {
  it('writes the AUDIT line of a refused write to the journal of its pack', () => {
    const w = createWorld(0);
    audit(w, {
      user: 'akim',
      pack: 'operation',
      action: 'POST /api/power',
      hosts: [],
      result: 'refused',
      message: 'm',
    });
    expect(w.journal[0]?.pack).toBe('operation');
    expect(w.journal[0]?.line).toBe(
      String.raw`AUDIT user="akim" pack="operation" action="POST /api/power" hosts="" result="refused" job="" message="m"`
    );
  });
});
