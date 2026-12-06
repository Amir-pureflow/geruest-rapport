import { describe, expect, it } from 'vitest';
import { REGIE_FASSUNG_STANDARD, regieFassung } from './regie_fassung';

describe('regieFassung (T-51)', () => {
  it('Standard ist Fassung A', () => {
    expect(REGIE_FASSUNG_STANDARD).toBe('a');
    expect(regieFassung('')).toBe('a');
  });
  it('liest ?fassung=a|b, auch gross geschrieben', () => {
    expect(regieFassung('?fassung=b')).toBe('b');
    expect(regieFassung('?fassung=B')).toBe('b');
    expect(regieFassung('?x=1&fassung=a')).toBe('a');
  });
  it('unbekannte Werte fallen auf den Standard', () => {
    expect(regieFassung('?fassung=c')).toBe(REGIE_FASSUNG_STANDARD);
    expect(regieFassung('?fassung=')).toBe(REGIE_FASSUNG_STANDARD);
  });
});
