import { it, expect } from 'vitest';
import { describeRisk, quantileMakeCount, QUANTILE_DOT_COUNT, riskBucket } from './risk';
it('dots always match the phrase bucket', () => {
  for (const p of [0.005, 0.02, 0.0452, 0.06, 0.1, 0.2, 0.45]) {
    const expected = QUANTILE_DOT_COUNT - Math.round(
      (describeRisk(p).startsWith('worse') ? Math.max(p, riskBucket(p).p) : riskBucket(p).p) * QUANTILE_DOT_COUNT);
    expect(quantileMakeCount(p), `p=${p}`).toBe(Math.min(QUANTILE_DOT_COUNT - 1, expected));
  }
});
