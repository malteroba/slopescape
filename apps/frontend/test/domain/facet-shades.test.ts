import { describe, expect, it } from 'vitest';
import { facetShades } from '@/domain/facet-shades';

describe('facetShades', () => {
    const indices = Uint32Array.from({ length: 3000 }, (_, i) => (i * 7919) % 1001);

    it('gives one shade per triangle within 1 ± jitter', () => {
        const shades = facetShades(indices, 0.04);
        expect(shades).toHaveLength(1000);
        for (const shade of shades) {
            expect(shade).toBeGreaterThanOrEqual(0.96);
            expect(shade).toBeLessThanOrEqual(1.04);
        }
    });

    it('varies between triangles and spreads around 1', () => {
        const shades = [...facetShades(indices, 0.04)];
        expect(new Set(shades).size).toBeGreaterThan(900);
        const mean = shades.reduce((sum, s) => sum + s, 0) / shades.length;
        expect(mean).toBeCloseTo(1, 2);
    });

    it('is deterministic', () => {
        expect(facetShades(indices, 0.04)).toEqual(facetShades(indices, 0.04));
    });

    it('is 1 everywhere without jitter', () => {
        expect([...facetShades(indices, 0)].every((s) => s === 1)).toBe(true);
    });
});
