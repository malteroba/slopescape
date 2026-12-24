import type { FeatureTarget } from '@/domain/feature-info/feature-info';
import type { Vec3 } from '@/domain/shared/geo';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { type TerrainModel, buildTerrainModel } from '@/domain/terrain/terrain-model';

/** Level ground at 1000 m, about 7.5 × 11 km around the origin of the local frame. */
export function flatTerrain(): TerrainModel {
    const values = new Float32Array(9).fill(1000);
    const bbox = { minLon: 9.85, minLat: 47.25, maxLon: 9.95, maxLat: 47.35 };
    return buildTerrainModel({ bbox, width: 3, height: 3, values, minElevation: 1000, maxElevation: 1000 }, new HypsometricPalette());
}

/** An element of 800 × 600 px at the top left of the page, although the test DOM has no layout. */
export function sizedElement(width = 800, height = 600): HTMLElement {
    const element = document.createElement('div');
    Object.defineProperties(element, { clientWidth: { value: width }, clientHeight: { value: height } });
    element.getBoundingClientRect = () => new DOMRect(0, 0, width, height);
    return element;
}

/** A lift along `line`; without points it has no lines. */
export function liftTarget(id: string, line: Vec3[], more: Partial<FeatureTarget> = {}): FeatureTarget {
    return {
        id,
        info: { kind: 'lift', icon: 'lift', title: id, subtitle: '', category: 'Chair lift', colors: [0xcc0000], facts: [] },
        lines: line.length > 0 ? [line] : [],
        lineColors: [0xcc0000],
        pickLines: line.length > 0 ? [line] : [],
        pickHalfWidthM: 5,
        ...more,
    };
}
