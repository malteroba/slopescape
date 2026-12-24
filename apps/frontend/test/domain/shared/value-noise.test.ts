import { describe, expect, it } from 'vitest';
import { valueNoise } from '@/domain/shared/value-noise';

describe('valueNoise', () => {
    const line = Array.from({ length: 2000 }, (_, i) => valueNoise(i * 0.05 - 50, 3.3));

    it('stays within -1 and 1 and uses most of the range', () => {
        expect(Math.min(...line)).toBeGreaterThanOrEqual(-1);
        expect(Math.max(...line)).toBeLessThanOrEqual(1);
        expect(Math.max(...line) - Math.min(...line)).toBeGreaterThan(1);
    });

    it('is smooth and deterministic', () => {
        for (let i = 1; i < line.length; i++) expect(Math.abs(line[i]! - line[i - 1]!)).toBeLessThan(0.16);
        expect(valueNoise(12.3, -4.5)).toBe(valueNoise(12.3, -4.5));
    });
});
