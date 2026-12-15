import { describe, expect, it } from 'vitest';
import { DIGIT_HEIGHT, DIGIT_WIDTH, digitPath } from '../lib/segments';

const segmentCount = (char: string) => digitPath(char).split('M').length - 1;

describe('seven-segment digits', () => {
  it('lights the right number of segments', () => {
    expect([...'0123456789'].map(segmentCount)).toEqual([6, 2, 5, 5, 4, 5, 6, 3, 7, 6]);
    expect(segmentCount('-')).toBe(1);
    expect(digitPath(' ')).toBe('');
  });

  it('draws every digit differently and inside its cell', () => {
    expect(new Set([...'0123456789'].map(digitPath)).size).toBe(10);
    const numbers = digitPath('8').match(/-?[\d.]+/g)!.map(Number);
    const xs = numbers.filter((_, i) => i % 2 === 0);
    const ys = numbers.filter((_, i) => i % 2 === 1);
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([0, DIGIT_WIDTH]);
    expect([Math.min(...ys), Math.max(...ys)]).toEqual([0, DIGIT_HEIGHT]);
  });
});
