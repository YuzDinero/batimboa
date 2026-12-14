import { describe, expect, it } from 'vitest';
import { STEP_TEMPLATE, estimate } from './estimate.js';

describe('estimate', () => {
  it('step shares sum to 100 %', () => {
    expect(STEP_TEMPLATE.reduce((s, x) => s + x.share, 0)).toBe(100);
  });

  it('120 m² standard in Yaoundé is 14.4 to 21.6 M FCFA', () => {
    const e = estimate(120, 'yaounde', 'std');
    expect(e.lowFcfa).toBe(14_400_000);
    expect(e.highFcfa).toBe(21_600_000);
    expect(Math.round(e.lowEurCents / 100)).toBe(21_953);
  });

  it('Douala costs more than Bafoussam', () => {
    expect(estimate(80, 'douala', 'eco').lowFcfa).toBeGreaterThan(estimate(80, 'bafoussam', 'eco').lowFcfa);
  });
});
