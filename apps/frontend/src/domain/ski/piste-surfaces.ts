import { bandShape } from '@/domain/geometry/band-polygon';
import { type FeatureLayer, SegmentBuilder } from '@/domain/geometry/line-segments';
import { LocalProjection } from '@/domain/geometry/local-projection';
import { type Region, outsideRegions, pointInRegion, region } from '@/domain/geometry/polygon-2d';
import { clipToBounds, dashes, densify, project } from '@/domain/geometry/polyline';
import type { RunConvention, SkiFeature, SkiRun } from '@/domain/map-data/ski-feature';
import type { HexColor } from '@/domain/shared/color';
import type { Point2 } from '@/domain/shared/point';
import { DEFAULT_RENDERING_STYLE, type PisteStyle } from '@/domain/style/rendering-style';
import { type DrapedSurface, DrapedSurfaceBuilder, addDrapedPolygon, groupRings, openRing } from '@/domain/terrain/draped-surface';
import { type TerrainModel, sampleSpacing, terrainHeightAt } from '@/domain/terrain/terrain-model';
import { difficultyRank, runColor } from './ski-feature-style';

/** A run surface: triangles draped on the terrain (see `DrapedSurface`). */
export type PisteSurface = DrapedSurface;

/** Runs as vector geometry: filled, outlined surfaces plus centre lines. */
export interface PisteScene {
    /**
     * In drawing order, later on top: the bands of estimated width, then the mapped areas, each with its outline;
     * empty for opacity 0.
     */
    surfaces: PisteSurface[];
    /** Runs mapped as lines; empty for opacity 0 (the default: areas and bands show the runs). */
    centerLines: FeatureLayer;
    /** Runs through tunnels as dashed lines on the surface, coloured like the outlines (map convention). */
    tunnels: FeatureLayer;
}

/** Distance within which the border of one run counts as shared with a run of the same colour, in metres. */
const SHARED_BORDER_M = 0.5;

interface OwnedRegion extends Region {
    /** The run (area) or band it belongs to; its own outline is not trimmed by it. */
    owner: number;
}

interface PendingOutline {
    polyline: Point2[];
    /** Colour of the run, to find the runs of the same colour. */
    color: HexColor;
    outlineColor: HexColor;
    owner: number;
    builder: SegmentBuilder;
}

/**
 * Turns runs into vector geometry on the terrain (FR-FEAT-003), sharp at any zoom:
 * - runs mapped as areas are filled with their real shape and outlined;
 * - runs mapped as lines get their centre line (if its opacity is above 0) and, where they lie outside such areas, an
 *   outlined band of estimated width around it;
 * - runs through tunnels get neither a fill nor a band, only a dashed line on the surface above them.
 * Everything outside the terrain is cut off.
 */
export function buildPistes(
    features: readonly SkiFeature[],
    model: TerrainModel,
    style: PisteStyle = DEFAULT_RENDERING_STYLE.runs,
    convention?: RunConvention
): PisteScene {
    const { offset, estimatedWidth, coveredFraction } = style;
    const projection = new LocalProjection(model.origin);
    const spacing = sampleSpacing(model);
    const drape = (p: Point2): { x: number; y: number; z: number } => ({ x: p.x, y: terrainHeightAt(model, p.x, p.z) + offset, z: p.z });
    // where runs of one surface overlap, the first one drawn shows (one stencil value per surface): the easier run
    const allRuns = features
        .filter((feature): feature is SkiRun => feature.kind === 'run')
        .sort((a, b) => difficultyRank(a) - difficultyRank(b));
    const runs = allRuns.filter((run) => !run.tunnel);
    const areas = new DrapedSurfaceBuilder();
    const bands = new DrapedSurfaceBuilder();
    // the opacities are applied against white and the runs drawn opaque, so they look the same on snow, rock or
    // forest: as if on white ground, without letting the ground below show through; a part with opacity 0 is left
    // empty (on white it would be white)
    const areaOutlines = new SegmentBuilder(style.outlineWidth, 1, { onTerrain: true });
    const bandOutlines = new SegmentBuilder(style.outlineWidth, 1, { onTerrain: true });
    const centerLines = new SegmentBuilder(style.centerLineWidth, 1, { onTerrain: true });
    const tunnels = new SegmentBuilder(style.outlineWidth, 1, { onTerrain: true });
    const areaPolygons: Region[] = [];
    // outlines are drawn once all runs are known: where a run meets another one of the same colour, the border between
    // them is left out, so they read as one run
    const pending: PendingOutline[] = [];
    const regions = new Map<HexColor, OwnedRegion[]>();
    const addRegion = (color: HexColor, owner: number, r: Region): void => {
        const list = regions.get(color) ?? [];
        list.push({ ...r, owner });
        regions.set(color, list);
    };
    let owner = 0;

    for (const run of runs.filter((r) => r.isArea)) {
        const color = runColor(run, style.colors, convention);
        const areaColor = onWhite(color, style.areaOpacity);
        const outlineColor = onWhite(color, style.outlineOpacity);
        const rings = run.lines.map((line) => openRing(project(line, projection))).filter((ring) => ring.length >= 3);
        owner++;
        for (const polygon of groupRings(rings)) {
            areaPolygons.push(polygon);
            if (style.areaOpacity > 0) {
                addDrapedPolygon(areas, polygon, model, offset, areaColor);
                addRegion(color, owner, polygon);
            }
        }
        for (const ring of style.outlineOpacity > 0 ? rings : []) {
            pending.push({ polyline: [...ring, ring[0]!], color, outlineColor, owner, builder: areaOutlines });
        }
    }

    for (const run of runs.filter((r) => !r.isArea)) {
        const color = runColor(run, style.colors, convention);
        const bandColor = onWhite(color, style.areaOpacity);
        const outlineColor = onWhite(color, style.outlineOpacity);
        const centerLineColor = onWhite(color, style.centerLineOpacity);
        for (const line of run.lines) {
            for (const piece of clipToBounds(project(line, projection), model.bounds)) {
                const points = densify(piece, spacing);
                if (points.length < 2) continue;
                if (style.centerLineOpacity > 0) centerLines.addPolyline(points.map(drape), centerLineColor);
                if (style.areaOpacity > 0 && insideFraction(points, areaPolygons) < coveredFraction) {
                    for (const part of partsOutsideAreas(piece, areaPolygons, estimatedWidth / 2)) {
                        const { fills, outlines } = bandShape(part, estimatedWidth);
                        owner++;
                        for (const outer of fills) {
                            const r = region(outer);
                            addDrapedPolygon(bands, r, model, offset, bandColor);
                            addRegion(color, owner, r);
                        }
                        // outlined like the areas, so a band stands out from the ground and from other runs
                        for (const polyline of style.outlineOpacity > 0 ? outlines : []) {
                            pending.push({ polyline, color, outlineColor, owner, builder: bandOutlines });
                        }
                    }
                }
            }
        }
    }

    for (const run of style.outlineOpacity > 0 ? allRuns.filter((r) => r.tunnel) : []) {
        const outlineColor = onWhite(runColor(run, style.colors, convention), style.outlineOpacity);
        for (const line of run.lines) {
            for (const piece of clipToBounds(project(line, projection), model.bounds)) {
                for (const dash of dashes(piece, style.tunnelDashM)) tunnels.addPolyline(densify(dash, spacing).map(drape), outlineColor);
            }
        }
    }

    for (const { polyline, color, outlineColor, owner: own, builder } of pending) {
        const sameColor = (regions.get(color) ?? []).filter((r) => r.owner !== own);
        // lines are drawn a bit nearer than surfaces, so the outline of a band would shine through the areas on top of it
        const others = builder === bandOutlines ? [...sameColor, ...areaPolygons] : sameColor;
        for (const part of outsideRegions(polyline, others, SHARED_BORDER_M)) {
            for (const piece of clipToBounds(part, model.bounds)) builder.addPolyline(densify(piece, spacing).map(drape), outlineColor);
        }
    }

    return {
        // areas are mapped, bands only estimated: where they overlap, the area lies on top
        surfaces: [
            { ...bands.build(1), outline: bandOutlines.build() },
            { ...areas.build(1), outline: areaOutlines.build() },
        ],
        centerLines: centerLines.build(),
        tunnels: tunnels.build(),
    };
}

/** `color` at `opacity` over white, as an opaque colour (sRGB, blended per channel like the renderer blends). */
export function onWhite(color: HexColor, opacity: number): HexColor {
    let result = 0;
    for (const shift of [16, 8, 0]) {
        const channel = (color >> shift) & 0xff;
        result = (result << 8) | Math.round(255 + (channel - 255) * opacity);
    }
    return result;
}

/**
 * The parts of a line run that need a band: those outside the mapped areas. Where a part meets an area it reaches
 * `overlapM` into it, so the straight end of the band is hidden below the area, however slanted its border is.
 */
function partsOutsideAreas(line: readonly Point2[], areas: readonly Region[], overlapM: number): Point2[][] {
    const isSame = (a: Point2, b: Point2): boolean => Math.hypot(a.x - b.x, a.z - b.z) < 1e-6;
    return outsideRegions(line, areas).map((part) => {
        const start = part[0]!;
        const end = part.at(-1)!;
        return [
            ...(isSame(start, line[0]!) ? [] : [beyond(part[1]!, start, overlapM)]),
            ...part,
            ...(isSame(end, line.at(-1)!) ? [] : [beyond(part.at(-2)!, end, overlapM)]),
        ];
    });
}

/** The point `distanceM` behind `to`, seen from `from`. */
function beyond(from: Point2, to: Point2, distanceM: number): Point2 {
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    return length === 0 ? to : { x: to.x + ((to.x - from.x) * distanceM) / length, z: to.z + ((to.z - from.z) * distanceM) / length };
}

function insideFraction(points: readonly Point2[], polygons: readonly Region[]): number {
    if (polygons.length === 0) return 0;
    const inside = points.filter((p) => polygons.some((polygon) => pointInRegion(p, polygon))).length;
    return inside / points.length;
}
