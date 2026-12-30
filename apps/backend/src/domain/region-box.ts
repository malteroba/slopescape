import { BoundingBox, type GeoPoint } from './bounding-box';
import { type GeoExtent, containsExtent, expandExtent, metresPerDegreeLat, metresPerDegreeLon } from './geo-extent';
import type { RegionLimits } from './region-limits';

export interface DerivedRegion {
    readonly bbox: BoundingBox;
    /** True if lifts or downhill runs are cut off, or anything of an area without any. */
    readonly isExcerpt: boolean;
}

const MAX_ASPECT = 2;
/** Stay slightly below the limit so rounding never makes the excerpt fail `RegionLimits`. */
const AREA_SAFETY = 0.99;

export interface RegionExtents {
    /** Everything that belongs to the area (lifts and runs). */
    readonly extent: GeoExtent;
    /** Core of the area (lifts); used as excerpt if the full extent is too large. */
    readonly core?: GeoExtent;
    /** Lifts and downhill runs; what else is cut off (long cross-country trails) does not make the region an excerpt. */
    readonly downhill?: GeoExtent;
}

/**
 * Render region of a ski area: `extent` plus `marginM` on all sides. If that exceeds the limits,
 * the core extent plus margin; if that is too large as well, the largest box of the same aspect ratio
 * (capped to 2:1) within the limit, centred on `anchor` (FR-SEARCH-005).
 */
export function deriveRegionBox(
    { extent, core, downhill }: RegionExtents,
    anchor: GeoPoint,
    limits: RegionLimits,
    marginM = 1000
): DerivedRegion {
    const full = toBox(expandExtent(extent, marginM));
    if (limits.accepts(full)) {
        return { bbox: full, isExcerpt: false };
    }
    const isExcerpt = (box: BoundingBox): boolean => !downhill || !containsExtent(box, downhill);
    const coreBox = core && toBox(expandExtent(core, marginM));
    if (coreBox && limits.accepts(coreBox)) {
        return { bbox: coreBox, isExcerpt: isExcerpt(coreBox) };
    }
    const widthM = full.widthDeg * metresPerDegreeLon(full.center().lat);
    const heightM = full.heightDeg * metresPerDegreeLat();
    const aspect = Math.min(MAX_ASPECT, Math.max(1 / MAX_ASPECT, widthM / heightM));
    const areaM2 = limits.maxAreaKm2 * 1e6 * AREA_SAFETY;
    const halfWidthDeg = Math.sqrt(areaM2 * aspect) / 2 / metresPerDegreeLon(anchor.lat);
    const halfHeightDeg = Math.sqrt(areaM2 / aspect) / 2 / metresPerDegreeLat();
    const excerpt = toBox({
        minLon: anchor.lon - halfWidthDeg,
        minLat: anchor.lat - halfHeightDeg,
        maxLon: anchor.lon + halfWidthDeg,
        maxLat: anchor.lat + halfHeightDeg,
    });
    return { bbox: excerpt, isExcerpt: isExcerpt(excerpt) };
}

/**
 * The region grown to contain the regions of connected ski areas, as many as fit into `limits` together
 * (ADR-0035); the one adding the least comes first.
 */
export function withConnectedRegions(region: BoundingBox, connected: readonly BoundingBox[], limits: RegionLimits): BoundingBox {
    let result = region;
    const remaining = [...connected];
    while (remaining.length > 0) {
        const unions = remaining.map((box) => result.union(box));
        const areas = unions.map((box) => box.areaKm2());
        const smallest = areas.indexOf(Math.min(...areas));
        if (!limits.accepts(unions[smallest]!)) break;
        result = unions[smallest]!;
        remaining.splice(smallest, 1);
    }
    return result;
}

const clamp = (value: number, limit: number): number => Math.min(limit, Math.max(-limit, value));

const toBox = (e: GeoExtent): BoundingBox =>
    BoundingBox.create(clamp(e.minLon, 180), clamp(e.minLat, 85), clamp(e.maxLon, 180), clamp(e.maxLat, 85));
