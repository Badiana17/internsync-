import assert from 'node:assert/strict';
import { test } from 'node:test';
import { manilaGreeting } from '../src/time.js';

test('greeting follows Manila time at each boundary', () => {
  const cases = [
    ['2026-12-02T20:59:59Z', 'Good evening'],
    ['2026-12-02T21:00:00Z', 'Good morning'],
    ['2026-12-03T03:59:59Z', 'Good morning'],
    ['2026-12-03T04:00:00Z', 'Good afternoon'],
    ['2026-12-03T09:59:59Z', 'Good afternoon'],
    ['2026-12-03T10:00:00Z', 'Good evening'],
    ['2026-12-03T16:00:00Z', 'Good evening'],
  ];
  for (const [instant, greeting] of cases) {
    assert.equal(manilaGreeting(instant), greeting, instant);
  }
});
