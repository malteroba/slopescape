import { describe, expect, it } from 'vitest';
import { type SkiArea, skiAreaLocation } from '@/domain/ski-areas/ski-area';

const area: SkiArea = {
    id: 'osm-relation-1',
    name: 'Damüls',
    countryCode: 'AT',
    country: 'Austria',
    activities: ['downhill'],
    bbox: { minLon: 9.8, minLat: 47.2, maxLon: 9.9, maxLat: 47.3 },
    isExcerpt: false,
};

describe('skiAreaLocation', () => {
    it.each<[Partial<SkiArea>, string]>([
        [{ region: 'Vorarlberg', locality: 'Damüls' }, 'Vorarlberg, Austria'],
        [{ locality: 'Damüls' }, 'Damüls, Austria'],
        [{}, 'Austria'],
        [
            { region: 'Tyrol', otherPlaces: [{ countryCode: 'CH', country: 'Switzerland', region: 'Grisons' }] },
            'Tyrol, Austria / Grisons, Switzerland',
        ],
        [{ region: 'Tyrol', otherPlaces: [{ countryCode: 'AT', country: 'Austria', region: 'Salzburg' }] }, 'Tyrol, Salzburg, Austria'],
        [{ locality: 'Ort', otherPlaces: [{ countryCode: 'DE', country: 'Germany' }] }, 'Ort, Austria / Germany'],
    ])('locates %o in %s', (overrides, location) => {
        expect(skiAreaLocation({ ...area, ...overrides })).toBe(location);
    });
});
