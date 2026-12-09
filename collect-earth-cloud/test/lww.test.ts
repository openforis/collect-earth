// Last write wins between a person's saves, by the times their computers give them: one stamped in the future (a clock
// running ahead) counts as saved when it arrived, so it does not beat the later saves of the person's other computer.
import { describe, expect, it } from 'vitest';
import { applyLww, FUTURE_TOLERANCE_MS } from '../src/lww.js';
import type { RecordRow } from '../src/types.js';
import { envelope } from './helpers.js';

const NOW = Date.UTC(2026, 11, 9, 18, 0, 0);
const stored = (modifiedOn: number): RecordRow => applyLww(envelope({ modifiedOn }), null, modifiedOn).row;

describe('applyLww', () => {
  it('keeps the newer save, and takes the same save again', () => {
    expect(applyLww(envelope({ modifiedOn: NOW - 1 }), stored(NOW), NOW + 5)).toMatchObject({ status: 'stale', row: { modifiedOn: NOW } });
    expect(applyLww(envelope({ modifiedOn: NOW }), stored(NOW), NOW + 5)).toMatchObject({ status: 'stored', row: { modifiedOn: NOW } });
    expect(applyLww(envelope({ modifiedOn: NOW + 1 }), stored(NOW), NOW + 5)).toMatchObject({ status: 'stored', row: { modifiedOn: NOW + 1 } });
  });

  it('takes a save stamped in the future as saved when it arrived', () => {
    const fiveHours = 5 * 3_600_000;
    // The office computer's clock runs five hours ahead
    const ahead = applyLww(envelope({ modifiedOn: NOW + fiveHours }), null, NOW);
    expect(ahead).toMatchObject({ status: 'stored', row: { modifiedOn: NOW } });
    // An hour later, at home: the later save wins
    expect(applyLww(envelope({ modifiedOn: NOW + 3_600_000 }), ahead.row, NOW + 3_600_000)).toMatchObject({ status: 'stored', row: { modifiedOn: NOW + 3_600_000 } });
    // The clocks' small difference is left alone
    expect(applyLww(envelope({ modifiedOn: NOW + FUTURE_TOLERANCE_MS }), null, NOW).row.modifiedOn).toBe(NOW + FUTURE_TOLERANCE_MS);
    expect(applyLww(envelope({ modifiedOn: NOW + FUTURE_TOLERANCE_MS + 1 }), null, NOW).row.modifiedOn).toBe(NOW);
  });
});
