import { describe, expect, it } from 'vitest';
import { isTileInRange, tileSolid } from '@/domain/geometry/small-objects';
import { SolidBuilder } from '@/domain/geometry/solid-builder';
import type { SolidTile } from '@/domain/geometry/solid-mesh';

/** Two boxes per call, 1 m wide, centred at the given x positions. */
function boxes(...centres: number[]): ReturnType<SolidBuilder['build']> {
    const builder = new SolidBuilder();
    for (const x of centres) {
        builder.startObject();
        builder.addBox({ x, z: 10 }, { x: 1, z: 0 }, 1, 1, 0, 2, 0x808080);
    }
    return builder.build();
}

describe('SolidBuilder objects', () => {
    it('records where each object starts and ignores empty ones', () => {
        const builder = new SolidBuilder();
        builder.startObject();
        builder.startObject();
        builder.addBox({ x: 0, z: 0 }, { x: 1, z: 0 }, 1, 1, 0, 1, 0);
        builder.startObject();

        const mesh = builder.build();

        expect(Array.from(mesh.objectStarts ?? [])).toEqual([0]);
    });

    it('marks no objects unless asked', () => {
        expect(new SolidBuilder().build().objectStarts).toBeUndefined();
    });
});

describe('tileSolid (NFR-PERF-005)', () => {
    it('groups whole objects into tiles by their centre and keeps their bounds', () => {
        // the box at 499.8 reaches into the next tile but belongs to the first by its centre
        const mesh = boxes(10, 499.8, 510);

        const tiles = tileSolid(mesh, 500, { distance: 3000 });

        expect(tiles).toHaveLength(2);
        const [first, second] = tiles as [SolidTile, SolidTile];
        expect(first.mesh.positions.length).toBe((mesh.positions.length * 2) / 3);
        expect(first.min.x).toBeCloseTo(9.5);
        expect(first.max.x).toBeCloseTo(500.3);
        expect(second.min.x).toBeCloseTo(509.5);
        expect(first.maxDistance).toBe(3000);
        expect(first.mesh.colors.length).toBe(first.mesh.positions.length);
    });

    it('treats a mesh without objects as one object', () => {
        const builder = new SolidBuilder();
        builder.addBox({ x: 0, z: 0 }, { x: 1, z: 0 }, 1, 1, 0, 1, 0);
        builder.addBox({ x: 900, z: 0 }, { x: 1, z: 0 }, 1, 1, 0, 1, 0);

        expect(tileSolid(builder.build(), 500, { distance: 100 })).toHaveLength(1);
    });

    it('lets larger objects stay visible farther, grouped by size class (NFR-PERF-005)', () => {
        const builder = new SolidBuilder();
        for (const [x, size] of [
            [10, 3],
            [30, 3.5],
            [50, 20],
        ] as const) {
            builder.startObject();
            builder.addBox({ x, z: 10 }, { x: 1, z: 0 }, size, 1, 0, 2, 0x808080);
        }

        const tiles = tileSolid(builder.build(), 500, { distancePerMetre: 100 });

        // the two small boxes share the 2–4 m class; the tile keeps the range of its largest object
        expect(tiles.map((tile) => tile.maxDistance).sort((a, b) => a - b)).toEqual([350, 2000]);
    });

    it('returns no tiles for an empty mesh', () => {
        expect(tileSolid(new SolidBuilder().build(), 500, { distance: 100 })).toEqual([]);
    });
});

describe('isTileInRange', () => {
    const tile: SolidTile = {
        mesh: { positions: new Float32Array(), colors: new Float32Array() },
        min: { x: 0, y: 0, z: 0 },
        max: { x: 100, y: 10, z: 100 },
        maxDistance: 1000,
    };

    it('measures from the nearest point of the tile', () => {
        expect(isTileInRange(tile, { x: 50, y: 500, z: 50 })).toBe(true);
        expect(isTileInRange(tile, { x: 1099, y: 10, z: 50 })).toBe(true);
        expect(isTileInRange(tile, { x: 800, y: 800, z: 50 })).toBe(false);
    });
});
