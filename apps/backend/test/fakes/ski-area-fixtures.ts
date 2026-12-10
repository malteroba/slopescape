import { BoundingBox } from '@/domain/bounding-box';
import type { SkiArea } from '@/domain/ski-area';

export function skiArea(overrides: Partial<SkiArea> & Pick<SkiArea, 'name'>): SkiArea {
    return {
        id: `osm-relation-${overrides.name.length}`,
        countryCode: 'AT',
        countryName: 'Austria',
        activities: ['downhill'],
        region: BoundingBox.create(9.8, 47.2, 9.9, 47.3),
        isExcerpt: false,
        anchor: { lon: 9.85, lat: 47.25 },
        liftCount: 10,
        ...overrides,
    };
}
