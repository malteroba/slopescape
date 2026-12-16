import { describe, expect, it } from 'vitest';
import { BoundingBox } from '@/domain/bounding-box';
import { BUS_ROUTES_LAYER } from '@/domain/bus-routes';
import type { OsmElement, OsmRelationMember } from '@/domain/osm-element';

const BOX = BoundingBox.create(9.8, 47.2, 9.9, 47.3);

const route = (tags: Record<string, string>, members: OsmRelationMember[], id = 1): OsmElement => ({
    type: 'relation',
    id,
    tags: { type: 'route', route: 'bus', ...tags },
    members,
});

const PLATFORM: OsmRelationMember = { type: 'node', ref: 11, role: 'platform', geometry: [[9.85, 47.25]] };
const STOP: OsmRelationMember = { type: 'node', ref: 12, role: 'stop_entry_only', geometry: [[9.8501, 47.2501]] };
const ROAD: OsmRelationMember = {
    type: 'way',
    ref: 21,
    role: '',
    geometry: [
        [9.85, 47.25],
        [9.95, 47.25],
    ],
};

describe('BUS_ROUTES_LAYER (FR-FEAT-020)', () => {
    it('selects bus route relations', () => {
        expect(BUS_ROUTES_LAYER.selectors).toEqual([{ types: ['relation'], key: 'route', value: 'bus' }]);
    });

    it('maps a route with its line, stops in the box and ways clipped to it', () => {
        const element = route(
            {
                'ref': '40',
                'name': 'Bus 40: Bezau => Damüls',
                'from': 'Bezau',
                'to': 'Damüls Kirche',
                'operator': 'Postbus',
                'network': 'https://vmobil.at',
                'network:short': 'VVV',
                'colour': '#E2001A',
            },
            [PLATFORM, STOP, { type: 'node', ref: 13, role: 'platform', geometry: [[10.1, 47.25]] }, ROAD]
        );

        expect(BUS_ROUTES_LAYER.toFeatures([element], BOX)).toEqual([
            {
                id: 'relation/1',
                ref: '40',
                name: 'Bus 40: Bezau => Damüls',
                from: 'Bezau',
                to: 'Damüls Kirche',
                operator: 'Postbus',
                network: 'VVV',
                colour: '#e2001a',
                stops: [
                    { id: 'node/11', position: [9.85, 47.25] },
                    { id: 'node/12', position: [9.8501, 47.2501] },
                ],
                lines: [
                    [
                        [9.85, 47.25],
                        [9.9, 47.25],
                    ],
                ],
            },
        ]);
    });

    it('takes the destination from the name when `to` is missing', () => {
        const [feature] = BUS_ROUTES_LAYER.toFeatures([route({ name: 'Bus 41: Faschina -> Bezau' }, [PLATFORM])], BOX);

        expect(feature?.to).toBe('Bezau');
    });

    it('leaves out platforms mapped as ways, members without geometry and broken colours', () => {
        const [feature] = BUS_ROUTES_LAYER.toFeatures(
            [
                route({ colour: 'red' }, [
                    PLATFORM,
                    { type: 'way', ref: 22, role: 'platform', geometry: ROAD.geometry },
                    { type: 'node', ref: 14, role: 'stop', geometry: [] },
                ]),
            ],
            BOX
        );

        expect(feature).toEqual({ id: 'relation/1', stops: [{ id: 'node/11', position: [9.85, 47.25] }], lines: [] });
    });

    it('skips routes outside the box, disused ones and other relations', () => {
        const outside = route({}, [{ type: 'node', ref: 13, role: 'platform', geometry: [[10.1, 47.25]] }], 1);
        const disused = route({ disused: 'yes' }, [PLATFORM], 2);
        const train: OsmElement = { type: 'relation', id: 3, tags: { type: 'route', route: 'train' }, members: [PLATFORM] };
        const multipolygon: OsmElement = { type: 'relation', id: 4, tags: { type: 'multipolygon', route: 'bus' }, members: [ROAD] };

        expect(BUS_ROUTES_LAYER.toFeatures([outside, disused, train, multipolygon], BOX)).toEqual([]);
    });
});
