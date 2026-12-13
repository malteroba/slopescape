import { describe, expect, it } from 'vitest';
import { orderedRunCategories, runCategories, withRunCategories } from '@/domain/run-category';
import type { SkiLift, SkiRun } from '@/domain/ski-feature';

const run = (uses: string[]): SkiRun => ({ kind: 'run', uses, isArea: false, lines: [] });
const lift: SkiLift = { kind: 'lift', lines: [] };

describe('runCategories (FR-FEAT-013)', () => {
    it('sorts runs by their OSM piste:type', () => {
        expect(runCategories(run(['downhill']))).toEqual(['pistes']);
        expect(runCategories({ ...run(['downhill']), difficulty: 'expert' })).toEqual(['pistes']);
        expect(runCategories({ ...run(['downhill']), difficulty: 'freeride' })).toEqual(['freeride']);
        expect(runCategories({ ...run(['downhill']), difficulty: 'extreme' })).toEqual(['freeride']);
        expect(runCategories({ ...run(['skitour']), difficulty: 'extreme' })).toEqual(['skitour']);
        expect(runCategories(run(['connection']))).toEqual(['pistes']);
        expect(runCategories(run(['snow_park']))).toEqual(['snow_park']);
        expect(runCategories(run(['nordic', 'skitour']))).toEqual(['nordic', 'skitour']);
        expect(runCategories(run(['sled']))).toEqual(['sled']);
        expect(runCategories(run(['hike']))).toEqual(['hike']);
        expect(runCategories(run(['fatbike']))).toEqual(['other']);
        expect(runCategories(run([]))).toEqual(['other']);
    });

    it('keeps the lifts and the runs with any shown category', () => {
        const downhill = run(['downhill']);
        const nordic = run(['nordic']);
        const both = run(['downhill', 'nordic']);

        const { features, attribution } = withRunCategories(
            { features: [lift, downhill, nordic, both], attribution: 'osd' },
            new Set(['nordic'])
        );

        expect(features).toEqual([lift, nordic, both]);
        expect(attribution).toBe('osd');
    });

    it('orders categories and drops duplicates', () => {
        expect(orderedRunCategories(['hike', 'pistes', 'hike'])).toEqual(['pistes', 'hike']);
    });
});
