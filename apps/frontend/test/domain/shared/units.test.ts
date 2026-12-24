import { describe, expect, it } from 'vitest';
import { formatElevation, formatLength, formatSpeed } from '@/domain/shared/units';

describe('units (FR-SET-004)', () => {
    it('formats lengths in metres and kilometres, or feet and miles', () => {
        expect(formatLength(1849)).toBe('1.8 km');
        expect(formatLength(437)).toBe('440 m');
        expect(formatLength(1849, 'imperial')).toBe('1.1 mi');
        expect(formatLength(437, 'imperial')).toBe('1,430 ft');
    });

    it('formats elevations', () => {
        expect(formatElevation(1234.4)).toBe('1234 m');
        expect(formatElevation(1234.4, 'imperial')).toBe('4,050 ft');
    });

    it('formats the speed of a lift', () => {
        expect(formatSpeed(5)).toBe('5.0 m/s');
        expect(formatSpeed(5, 'imperial')).toBe('984 ft/min');
    });
});
