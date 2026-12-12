import type { GeoExtent } from './geo-extent';
import type { LonLat } from './osm-element';

/**
 * Area bounded by closed rings in WGS84, combined even-odd (holes are rings inside rings), e.g. the
 * boundary of an OSM extract.
 */
export class GeoPolygon {
    private constructor(
        readonly rings: readonly (readonly LonLat[])[],
        readonly extent: GeoExtent
    ) {}

    /** @throws Error if there is no ring with at least three points. */
    static create(rings: readonly (readonly LonLat[])[]): GeoPolygon {
        const valid = rings.filter((ring) => ring.length >= 3);
        if (valid.length === 0) throw new Error('A polygon needs at least one ring with three points.');
        const points = valid.flat();
        const extent = {
            minLon: Math.min(...points.map(([lon]) => lon)),
            minLat: Math.min(...points.map(([, lat]) => lat)),
            maxLon: Math.max(...points.map(([lon]) => lon)),
            maxLat: Math.max(...points.map(([, lat]) => lat)),
        };
        return new GeoPolygon(valid, extent);
    }

    /** Even-odd point-in-polygon test (ray casting). */
    contains([lon, lat]: LonLat): boolean {
        let inside = false;
        for (const ring of this.rings) {
            for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
                const [xi, yi] = ring[i]!;
                const [xj, yj] = ring[j]!;
                if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
            }
        }
        return inside;
    }

    /** Whether the box lies completely inside: all corners inside and no boundary edge touches the box. */
    containsBox(box: GeoExtent): boolean {
        const corners: LonLat[] = [
            [box.minLon, box.minLat],
            [box.maxLon, box.minLat],
            [box.maxLon, box.maxLat],
            [box.minLon, box.maxLat],
        ];
        if (!corners.every((corner) => this.contains(corner))) return false;
        return !this.rings.some((ring) => ring.some((point, i) => segmentTouchesBox(point, ring[(i + 1) % ring.length]!, box)));
    }
}

const inBox = ([lon, lat]: LonLat, box: GeoExtent): boolean =>
    lon >= box.minLon && lon <= box.maxLon && lat >= box.minLat && lat <= box.maxLat;

/** Whether segment a–b touches the box (Liang–Barsky clipping). */
function segmentTouchesBox(a: LonLat, b: LonLat, box: GeoExtent): boolean {
    if (inBox(a, box) || inBox(b, box)) return true;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    let t0 = 0;
    let t1 = 1;
    const edges: [number, number][] = [
        [-dx, a[0] - box.minLon],
        [dx, box.maxLon - a[0]],
        [-dy, a[1] - box.minLat],
        [dy, box.maxLat - a[1]],
    ];
    for (const [p, q] of edges) {
        if (p === 0) {
            if (q < 0) return false;
            continue;
        }
        const t = q / p;
        if (p < 0) t0 = Math.max(t0, t);
        else t1 = Math.min(t1, t);
        if (t0 > t1) return false;
    }
    return true;
}
