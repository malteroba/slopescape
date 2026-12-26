import { LocalProjection } from '@/domain/geometry/local-projection';
import { MaskGrid } from '@/domain/geometry/mask-grid';
import { distanceToSegment } from '@/domain/geometry/polygon-2d';
import { project } from '@/domain/geometry/polyline';
import type { LandCoverFeature } from '@/domain/map-data/land-cover';
import { type ElevationGrid, bboxCenter } from '@/domain/shared/geo';
import type { Point2 } from '@/domain/shared/point';
import type { RenderingStyle } from '@/domain/style/rendering-style';
import type { FineSamples } from '@/domain/terrain/terrain-mesh';

export type WaterChannelStyle = Pick<RenderingStyle, 'water' | 'streams'>;

export interface CarvedTerrain {
    grid: ElevationGrid;
    /** How far each sample was lowered, in metres. */
    depths: Float32Array;
    /** The channels with the upper edges of their banks, for the low-poly mesh. */
    fine: FineSamples;
}

/** The flat bed reaches this far beyond the water, in grid cells, so that at least one sample across lies on it. */
const BED_MARGIN_CELLS = 0.5;
/** Width of a bank from the bed up to the untouched ground, in grid cells. */
const BANK_CELLS = 0.5;
/** Samples this far beyond the bank (in grid cells) keep the mesh from widening the channel. */
const EDGE_CELLS = 0.5;
/** Error of the low-poly mesh along the channels as a share of their depth. */
const FINE_ERROR_SHARE = 0.35;

/** Whether a feature is water that `carveWater` lowers the ground for. */
export function isWater({ kind }: LandCoverFeature): boolean {
    return kind === 'water' || kind === 'river' || kind === 'stream';
}

/**
 * Lowers the ground under rivers and water areas (`water.channelDepth`) and streams (`streams.channelDepth`), so that they
 * lie in a shallow channel (ADR-0049). The channels are as narrow as the grid allows: about two cells for a stream.
 * `undefined` if there is nothing to lower.
 */
export function carveWater(
    grid: ElevationGrid,
    features: readonly LandCoverFeature[],
    style: WaterChannelStyle
): CarvedTerrain | undefined {
    const { bbox, width, height } = grid;
    const riverDepth = style.water.channelDepth;
    const streamDepth = style.streams.channelDepth;
    if (width < 2 || height < 2 || (riverDepth <= 0 && streamDepth <= 0)) return undefined;

    const projection = new LocalProjection(bboxCenter(bbox));
    const halfLon = ((bbox.maxLon - bbox.minLon) / 2) * (1 - 1 / width);
    const halfLat = ((bbox.maxLat - bbox.minLat) / 2) * (1 - 1 / height);
    const { lon, lat } = projection.origin;
    const samples = new MaskGrid(
        {
            min: projection.toLocal({ lon: lon - halfLon, lat: lat + halfLat }, 0),
            max: projection.toLocal({ lon: lon + halfLon, lat: lat - halfLat }, 0),
        },
        1,
        { nx: width, nz: height }
    );
    const channels = new Channels(samples);
    for (const feature of features) {
        if (feature.type !== 'area' || feature.kind !== 'water' || riverDepth <= 0) continue;
        const rings = feature.rings.map((ring) => project(ring, projection));
        channels.area(rings, riverDepth);
    }
    for (const feature of features) {
        if (feature.type !== 'line') continue;
        const [depth, waterWidth] = feature.kind === 'river' ? [riverDepth, style.water.riverWidth] : [streamDepth, 0];
        if (depth > 0) channels.line(project(feature.line, projection), waterWidth / 2, depth, false);
    }
    if (!channels.any) return undefined;

    const values = grid.values.map((value, i) => value - channels.depths[i]!);
    let minElevation = Infinity;
    let maxElevation = -Infinity;
    for (const value of values) {
        if (value < minElevation) minElevation = value;
        if (value > maxElevation) maxElevation = value;
    }
    const shallowest = Math.min(...[riverDepth, streamDepth].filter((depth) => depth > 0));
    return {
        grid: { ...grid, values, minElevation, maxElevation },
        depths: channels.depths,
        fine: { mask: channels.fine, errorM: shallowest * FINE_ERROR_SHARE },
    };
}

/** Collects how deep each terrain sample lies in a channel; where channels meet, the deeper one counts. */
class Channels {
    readonly depths: Float32Array;
    readonly fine: Uint8Array;
    any = false;

    constructor(private readonly samples: MaskGrid) {
        this.depths = samples.layer(0);
        this.fine = new Uint8Array(this.depths.length);
    }

    /**
     * A water area (rings combined even-odd): its inside is lowered as a whole, with the bank outside its shore. Areas go
     * before the lines, whose depth may be larger.
     */
    area(rings: readonly (readonly Point2[])[], depth: number): void {
        this.samples.fill(this.depths, rings, depth);
        for (const ring of rings) this.line(ring, 0, depth, true);
    }

    /** A band of `halfWidth` around a line or closed ring. */
    line(line: readonly Point2[], halfWidth: number, depth: number, closed: boolean): void {
        const { nx, nz, dx, dz, min, cellSize } = this.samples;
        const bed = halfWidth + BED_MARGIN_CELLS * cellSize;
        const bank = BANK_CELLS * cellSize;
        const reach = bed + bank + EDGE_CELLS * cellSize;
        const segments = closed ? line.length : line.length - 1;
        for (let k = 0; k < segments; k++) {
            const a = line[k]!;
            const b = line[(k + 1) % line.length]!;
            const i0 = Math.max(0, Math.ceil((Math.min(a.x, b.x) - reach - min.x) / dx));
            const i1 = Math.min(nx - 1, Math.floor((Math.max(a.x, b.x) + reach - min.x) / dx));
            const j0 = Math.max(0, Math.ceil((Math.min(a.z, b.z) - reach - min.z) / dz));
            const j1 = Math.min(nz - 1, Math.floor((Math.max(a.z, b.z) + reach - min.z) / dz));
            for (let j = j0; j <= j1; j++) {
                for (let i = i0; i <= i1; i++) {
                    const distance = distanceToSegment({ x: this.samples.x(i), z: this.samples.z(j) }, a, b);
                    if (distance > reach) continue;
                    const sample = j * nx + i;
                    this.fine[sample] = 1;
                    this.any = true;
                    const lowered = depth * Math.min(1, (bed + bank - distance) / bank);
                    if (lowered > this.depths[sample]!) this.depths[sample] = lowered;
                }
            }
        }
    }
}
