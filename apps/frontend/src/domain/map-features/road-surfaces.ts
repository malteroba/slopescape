import { bandJoints, bandShape } from '@/domain/geometry/band-polygon';
import { LocalProjection } from '@/domain/geometry/local-projection';
import { region, simplifyPolyline } from '@/domain/geometry/polygon-2d';
import { clipToBounds, project } from '@/domain/geometry/polyline';
import type { Road } from '@/domain/map-data/road';
import type { Bridge } from '@/domain/map-features/bridges';
import type { RoadStyle } from '@/domain/style/rendering-style';
import { type DrapedSurface, DrapedSurfaceBuilder, addDrapedPolygon } from '@/domain/terrain/draped-surface';
import type { TerrainModel } from '@/domain/terrain/terrain-model';

/**
 * Main roads as bands of their class width, as one opaque surface draped on the terrain like the rivers (ADR-0025):
 * sharp at any zoom. The lines are simplified to half their width first; the band hides that detail.
 * Ways meeting at an end are joined without a gap, also where they lead onto one of the `bridges`; roads on these are left out.
 */
export function buildRoads(
    roads: readonly Road[],
    model: TerrainModel,
    style: RoadStyle,
    bridges: readonly Pick<Bridge, 'points' | 'width'>[] = []
): DrapedSurface {
    const projection = new LocalProjection(model.origin);
    const surface = new DrapedSurfaceBuilder();
    const bands = roads.flatMap((road) => {
        if (road.bridge) return [];
        const width = style.widths[road.roadClass];
        return clipToBounds(project(road.line, projection), model.bounds).map((piece) => ({
            points: simplifyPolyline(piece, width / 2),
            width,
        }));
    });
    for (const fill of [...bands.flatMap(({ points, width }) => bandShape(points, width).fills), ...bandJoints([...bands, ...bridges])]) {
        addDrapedPolygon(surface, region(fill), model, style.offset, style.color);
    }
    return surface.build(1);
}
