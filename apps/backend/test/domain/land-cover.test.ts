import { describe, expect, it } from 'vitest';
import { BoundingBox } from '@/domain/bounding-box';
import { LAND_COVER_LAYER, type LandCover, classifyLandCover } from '@/domain/land-cover';
import type { LonLat, OsmElement } from '@/domain/osm-element';
import { squareWay } from '~/fakes/fake-osm-element-source';

const BOX = BoundingBox.create(9.87, 47.27, 9.89, 47.29);
const build = (elements: OsmElement[]): LandCover[] => LAND_COVER_LAYER.toFeatures(elements, BOX);

describe('classifyLandCover', () => {
    it.each([
        [{ landuse: 'forest' }, 'forest'],
        [{ natural: 'wood' }, 'forest'],
        [{ natural: 'heath' }, 'scrub'],
        [{ landuse: 'meadow' }, 'grassland'],
        [{ natural: 'bare_rock' }, 'rock'],
        [{ natural: 'shingle' }, 'scree'],
        [{ natural: 'glacier' }, 'glacier'],
        [{ landuse: 'reservoir' }, 'water'],
        [{ waterway: 'riverbank' }, 'water'],
        [{ landuse: 'forest', natural: 'scree' }, 'scree'],
        [{ landuse: 'residential' }, undefined],
    ])('classifies %o as %s', (tags, kind) => {
        expect(classifyLandCover(tags)).toBe(kind);
    });
});

describe('LAND_COVER_LAYER', () => {
    it('selects every land-cover tag and the waterways', () => {
        expect(LAND_COVER_LAYER.selectors).toContainEqual({ types: ['way', 'relation'], key: 'natural', value: 'wood' });
        expect(LAND_COVER_LAYER.selectors).toContainEqual({ types: ['way'], key: 'waterway', value: 'stream' });
    });

    it('builds areas from closed ways with open rings', () => {
        const [feature] = build([squareWay(1, { natural: 'wood' }, [9.88, 47.28])]);

        expect(feature).toMatchObject({ id: 'way/1', type: 'area', kind: 'forest' });
        expect(feature?.type === 'area' && feature.rings).toEqual([expect.any(Array)]);
        expect(feature?.type === 'area' && feature.rings[0]).toHaveLength(4);
    });

    it('assembles multipolygons from their member ways, holes included', () => {
        const outer = squareWay(2, {}, [9.88, 47.28], 0.004);
        const inner = squareWay(3, {}, [9.88, 47.28], 0.001);
        const geometry = (way: OsmElement): readonly LonLat[] => (way.type === 'way' ? way.geometry : []);
        const [feature] = build([
            {
                type: 'relation',
                id: 4,
                tags: { type: 'multipolygon', natural: 'scree' },
                members: [
                    { role: 'outer', geometry: geometry(outer).slice(0, 3) },
                    { role: 'outer', geometry: geometry(outer).slice(2) },
                    { role: 'inner', geometry: geometry(inner) },
                ],
            },
        ]);

        expect(feature).toMatchObject({ id: 'relation/4', type: 'area', kind: 'scree' });
        expect(feature?.type === 'area' && feature.rings).toHaveLength(2);
    });

    it('clips areas to the box and drops those outside', () => {
        const features = build([squareWay(5, { natural: 'glacier' }, [9.87, 47.28], 0.004), squareWay(6, { natural: 'water' }, [10, 48])]);

        expect(features).toHaveLength(1);
        const ring = features[0]?.type === 'area' ? features[0].rings[0]! : [];
        expect(Math.min(...ring.map(([lon]) => lon))).toBe(9.87);
    });

    it('builds clipped waterway lines and skips culverts', () => {
        const features = build([
            {
                type: 'way',
                id: 7,
                tags: { waterway: 'stream' },
                geometry: [
                    [9.86, 47.28],
                    [9.88, 47.28],
                ],
            },
            {
                type: 'way',
                id: 8,
                tags: { waterway: 'river', tunnel: 'culvert' },
                geometry: [
                    [9.875, 47.28],
                    [9.88, 47.28],
                ],
            },
        ]);

        expect(features).toEqual([
            {
                id: 'way/7',
                type: 'line',
                kind: 'stream',
                line: [
                    [9.87, 47.28],
                    [9.88, 47.28],
                ],
            },
        ]);
    });
});
