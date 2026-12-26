import type { FeatureInfo, FeatureTarget } from '@/domain/feature-info/feature-info';
import type { Label, PinIcon } from '@/domain/feature-info/labels';
import { LocalProjection } from '@/domain/geometry/local-projection';
import { distanceToSegment, pointInRing, ringArea } from '@/domain/geometry/polygon-2d';
import { isWithinBounds } from '@/domain/geometry/polyline';
import type { Building, BuildingCategory } from '@/domain/map-data/building';
import type { HexColor } from '@/domain/shared/color';
import type { GeoPoint, Vec3 } from '@/domain/shared/geo';
import type { Point2 } from '@/domain/shared/point';
import type { BuildingStyle } from '@/domain/style/rendering-style';
import { type TerrainModel, naturalElevationAt, terrainHeightAt } from '@/domain/terrain/terrain-model';
import { type BuildingOutline, buildBuildingOutlines } from './building-blocks';

/** The pointer hits a point of interest within this distance of its location (plus the pixel tolerance of the picking). */
export const POI_RADIUS_M = 15;
/** A point of interest mapped as a point belongs to a building whose footprint is at most this far away. */
const BUILDING_DISTANCE_M = 3;
/** Points of the highlighted circle on the ground. */
const CIRCLE_SEGMENTS = 48;
/** The circle lies this far above the terrain, so that the terrain does not hide it. */
const CIRCLE_LIFT_M = 1.5;

/** A point of interest to hover and select, e.g. a restaurant or a bus stop (FR-FEAT-008). */
export interface PoiMarker {
    /** Id of the target and its pin. */
    id: string;
    /** Id of the building that is the point of interest itself (mapped as an area), if any. */
    buildingId?: string;
    position: GeoPoint;
    color: HexColor;
    icon: PinIcon;
    /** Whether it gets a pin (with `pins` on). */
    pin: boolean;
    /**
     * Whether it is shown when it lies in (or within 3 m of) a building other than its own outline, by that building's
     * category; shown if not given. E.g. a parking lot in a hotel belongs to the hotel's guests.
     */
    inBuilding?: (category: BuildingCategory) => boolean;
    /** Whether it is never joined with a building (its own or one it lies in): shown at its location only. */
    standalone?: boolean;
    /** Flag and panel content, given the elevation of the location in metres. */
    describe: (elevationM: number) => FeatureInfo;
}

/** Targets of points of interest and, if wanted, their pins. */
export interface PoiTargets {
    targets: FeatureTarget[];
    pins: Label[];
}

/**
 * Targets of points of interest (FR-FEAT-008): each is hit within `POI_RADIUS_M` of its location and, if it lies in a
 * house (its own outline, or a building around the point), anywhere on that house. The highlight is the circle on the
 * ground, or only the outline of the house where there is one. With `pins`, every marker that wants one gets a pin
 * (its icon) on the roof centre of its house or at its location; the pin has the target's id and is hit too.
 */
export function buildPoiTargets(
    markers: readonly PoiMarker[],
    buildings: readonly Building[],
    model: TerrainModel,
    style: BuildingStyle,
    cableHeight: number,
    options: { pins: boolean }
): PoiTargets {
    if (markers.length === 0) return { targets: [], pins: [] };
    const projection = new LocalProjection(model.origin);
    const outlines = buildBuildingOutlines(
        buildings.filter((building) => building.shape.type === 'footprint'),
        model,
        style,
        cableHeight
    );
    const byId = new Map(outlines.map((outline) => [outline.id, outline]));
    const targets: FeatureTarget[] = [];
    const pins: Label[] = [];
    for (const marker of markers) {
        const { x, z } = projection.toLocal(marker.position, 0);
        if (!isWithinBounds({ x, z }, model.bounds)) continue;
        const ground = { x, y: terrainHeightAt(model, x, z), z };
        const own = marker.buildingId !== undefined ? byId.get(marker.buildingId) : undefined;
        const house = marker.standalone ? undefined : (own ?? houseAround({ x, z }, outlines));
        if (!own && house && marker.inBuilding && !marker.inBuilding(house.category)) continue;
        // the flag stands on the roof, also when the circle is hit
        const roof = house && { x: house.center.x, y: house.top, z: house.center.z };
        // highlighted: the house if there is one, else the circle
        const lines = house ? house.edges : [groundCircle({ x, z }, POI_RADIUS_M, model)];
        const info = marker.describe(naturalElevationAt(model, x, z));
        const pin = roof ?? ground;
        const withPin = options.pins && marker.pin;
        targets.push({
            id: marker.id,
            info,
            lines,
            lineColors: lines.map(() => marker.color),
            // a point with a band: the circle around the location; and the pin (on the roof)
            pickLines: [[ground, ground]],
            pickHalfWidthM: POI_RADIUS_M,
            ...(withPin && { pickPins: [{ position: pin }] }),
            ...(roof && { pickAreas: [{ corners: house!.corners, anchor: roof }], flagAnchor: roof }),
            // the ring grows from the location (its centre, lifted like the ring)
            ...(!house && { growFrom: { ...ground, y: ground.y + CIRCLE_LIFT_M } }),
        });
        if (withPin) {
            pins.push({
                id: marker.id,
                kind: 'pin',
                icon: marker.icon,
                color: marker.color,
                position: pin,
                title: info.title,
                priority: 0,
            });
        }
    }
    return { targets, pins };
}

/** The smallest building whose footprint lies within `BUILDING_DISTANCE_M` of the point. */
function houseAround(p: Point2, outlines: readonly BuildingOutline[]): BuildingOutline | undefined {
    let best: { outline: BuildingOutline; area: number } | undefined;
    for (const outline of outlines) {
        if (!isInBoxAround(p, outline.footprint, BUILDING_DISTANCE_M)) continue;
        if (distanceToFootprint(p, outline.footprint) > BUILDING_DISTANCE_M) continue;
        const area = ringArea(outline.footprint);
        if (!best || area < best.area) best = { outline, area };
    }
    return best?.outline;
}

function groundCircle(center: Point2, radius: number, model: TerrainModel): Vec3[] {
    return Array.from({ length: CIRCLE_SEGMENTS + 1 }, (_, i) => {
        const angle = (i / CIRCLE_SEGMENTS) * 2 * Math.PI;
        const x = center.x + radius * Math.cos(angle);
        const z = center.z + radius * Math.sin(angle);
        return { x, y: terrainHeightAt(model, x, z) + CIRCLE_LIFT_M, z };
    });
}

/** Whether `p` lies in the bounding box of the ring enlarged by `margin`: rules out most buildings cheaply. */
function isInBoxAround(p: Point2, ring: readonly Point2[], margin: number): boolean {
    let [minX, maxX, minZ, maxZ] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const { x, z } of ring) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
    }
    return p.x >= minX - margin && p.x <= maxX + margin && p.z >= minZ - margin && p.z <= maxZ + margin;
}

/** Distance from a point to a footprint on the x/z plane, 0 inside it. */
function distanceToFootprint(p: Point2, ring: readonly Point2[]): number {
    if (pointInRing(p, ring)) return 0;
    return Math.min(...ring.map((a, i) => distanceToSegment(p, a, ring[(i + 1) % ring.length]!)));
}
