import { describe, expect, it } from 'vitest';
import { type SkiArea, skiAreaLabel } from '@/domain/ski-area';

const area: SkiArea = {
    id: 'osm-relation-1',
    name: 'Damüls',
    countryCode: 'AT',
    country: 'Austria',
    activities: ['downhill'],
    bbox: { minLon: 9.8, minLat: 47.2, maxLon: 9.9, maxLat: 47.3 },
    isExcerpt: false,
};

describe('skiAreaLabel', () => {
    it.each<[Partial<SkiArea>, string]>([
        [{ region: 'Vorarlberg', locality: 'Damüls' }, 'Damüls (Vorarlberg, Austria)'],
        [{ locality: 'Damüls' }, 'Damüls (Damüls, Austria)'],
        [{}, 'Damüls (Austria)'],
    ])('labels %o as %s', (overrides, label) => {
        expect(skiAreaLabel({ ...area, ...overrides })).toBe(label);
    });
});
