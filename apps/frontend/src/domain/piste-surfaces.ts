import { bandShape } from './band-polygon';
import { type DrapedSurface, DrapedSurfaceBuilder, addDrapedPolygon, groupRings, openRing } from './draped-surface';
import { type FeatureLayer, type Point2, SegmentBuilder, clipToBounds, densify, project, sampleSpacing } from './feature-layers';
import { LocalProjection } from './local-projection';
import { type Region, outsideRegions, pointInRegion, region } from './polygon-2d';
import { DEFAULT_RENDERING_STYLE, type PisteStyle } from './rendering-style';
import type { SkiFeature, SkiRun } from './ski-feature';
import { type HexColor, difficultyRank, runColor } from './ski-feature-style';
import { type TerrainModel, terrainHeightAt } from './terrain-model';

export { groupRings } from './draped-surface';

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
 * - runs mapped as lines get their centre line (if its opacity is above 0); inside such an area nothing else;
 * - all other line runs get an outlined band of estimated width around their line;
 * - runs through tunnels get neither a fill nor a band, only a dashed line on the surface above them.
 * Everything outside the terrain is cut off.
 */
export function buildPistes(
    features: readonly SkiFeature[],
    model: TerrainModel,
    style: PisteStyle = DEFAULT_RENDERING_STYLE.runs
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
    const areaOutlines = new SegmentBuilder(style.outlineWidth, 1);
    const bandOutlines = new SegmentBuilder(style.outlineWidth, 1);
    const centerLines = new SegmentBuilder(style.centerLineWidth, 1);
    const tunnels = new SegmentBuilder(style.outlineWidth, 1);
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
        const color = runColor(run, style.colors);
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
        const color = runColor(run, style.colors);
        const bandColor = onWhite(color, style.areaOpacity);
        const outlineColor = onWhite(color, style.outlineOpacity);
        const centerLineColor = onWhite(color, style.centerLineOpacity);
        for (const line of run.lines) {
            for (const piece of clipToBounds(project(line, projection), model.bounds)) {
                const points = densify(piece, spacing);
                if (points.length < 2) continue;
                if (style.centerLineOpacity > 0) centerLines.addPolyline(points.map(drape), centerLineColor);
                if (style.areaOpacity > 0 && insideFraction(points, areaPolygons) < coveredFraction) {
                    const { fills, outlines } = bandShape(piece, estimatedWidth);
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

    for (const run of style.outlineOpacity > 0 ? allRuns.filter((r) => r.tunnel) : []) {
        const outlineColor = onWhite(runColor(run, style.colors), style.outlineOpacity);
        for (const line of run.lines) {
            for (const piece of clipToBounds(project(line, projection), model.bounds)) {
                for (const dash of dashes(piece, style.tunnelDashM)) tunnels.addPolyline(densify(dash, spacing).map(drape), outlineColor);
            }
        }
    }

    for (const { polyline, color, outlineColor, owner: own, builder } of pending) {
        const others = (regions.get(color) ?? []).filter((r) => r.owner !== own);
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

/** The dashes of a dashed polyline: pieces of `dashM`, separated by gaps of the same length, starting with a dash. */
export function dashes(points: readonly Point2[], dashM: number): Point2[][] {
    const result: Point2[][] = [];
    if (points.length < 2) return result;
    let inDash = true;
    // length left of the current dash or gap
    let left = dashM;
    let current: Point2[] = [points[0]!];
    for (let i = 1; i < points.length; i++) {
        const a = points[i - 1]!;
        const b = points[i]!;
        const length = Math.hypot(b.x - a.x, b.z - a.z);
        let t = 0;
        while (length - t > left) {
            t += left;
            const p = { x: a.x + ((b.x - a.x) * t) / length, z: a.z + ((b.z - a.z) * t) / length };
            if (inDash) {
                current.push(p);
                result.push(current);
            }
            current = [p];
            inDash = !inDash;
            left = dashM;
        }
        left -= length - t;
        if (inDash) current.push(b);
    }
    if (inDash && current.length > 1) result.push(current);
    return result;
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

function insideFraction(points: readonly Point2[], polygons: readonly Region[]): number {
    if (polygons.length === 0) return 0;
    const inside = points.filter((p) => polygons.some((polygon) => pointInRegion(p, polygon))).length;
    return inside / points.length;
}
