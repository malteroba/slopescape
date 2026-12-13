import { describe, expect, it } from 'vitest';
import { BoundingBox } from '@/domain/bounding-box';
import type { OsmElement } from '@/domain/osm-element';
import { PLACES_LAYER, type Place } from '@/domain/places';

const BOX = BoundingBox.create(9.87, 47.27, 9.89, 47.29);
const build = (elements: OsmElement[]): Place[] => PLACES_LAYER.toFeatures(elements, BOX);
const node = (id: number, tags: Record<string, string>, position: [number, number] = [9.88, 47.28]): OsmElement => ({
    type: 'node',
    id,
    tags,
    position,
});

describe('PLACES_LAYER (FR-FEAT-016)', () => {
    it('selects place nodes from city to locality', () => {
        expect(PLACES_LAYER.id).toBe('places');
        expect(PLACES_LAYER.selectors).toContainEqual({ types: ['node'], key: 'place', value: 'locality' });
        expect(PLACES_LAYER.selectors).toHaveLength(6);
    });

    it('keeps named places with their kind', () => {
        expect(build([node(1, { place: 'village', name: 'Obertauern' }), node(2, { place: 'locality', name: 'Seekar' })])).toEqual([
            { id: 'node/1', kind: 'village', name: 'Obertauern', position: [9.88, 47.28] },
            { id: 'node/2', kind: 'locality', name: 'Seekar', position: [9.88, 47.28] },
        ]);
    });

    it('drops unnamed places, other place kinds and places outside the box', () => {
        const places = build([
            node(1, { place: 'hamlet' }),
            node(2, { place: 'hamlet', name: ' ' }),
            node(3, { place: 'neighbourhood', name: 'Zentrum' }),
            node(4, { place: 'village', name: 'Lech' }, [9.9, 47.28]),
        ]);

        expect(places).toEqual([]);
    });
});
