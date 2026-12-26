import { LocalProjection } from '@/domain/geometry/local-projection';
import { MaskGrid } from '@/domain/geometry/mask-grid';
import { distanceToSegment } from '@/domain/geometry/polygon-2d';
import { project } from '@/domain/geometry/polyline';
import type { Cliff } from '@/domain/map-data/cliff';
import type { LandCoverFeature } from '@/domain/map-data/land-cover';
import { type ElevationGrid, bboxCenter } from '@/domain/shared/geo';
import type { Point2 } from '@/domain/shared/point';
import type { RenderingStyle } from '@/domain/style/rendering-style';
import type { FineSamples } from '@/domain/terrain/terrain-mesh';

export type WaterChannelStyle = Pick<RenderingStyle, 'water'>;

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

/** Whether a feature is water that `carveWater` lowers the ground for: streams are too many. */
export function isWater({ kind }: LandCoverFeature): boolean {
    return kind === 'water' || kind === 'river';
}

/**
 * Lowers the ground under rivers and water areas by `water.channelDepth`, so that they lie in a shallow channel
 * (ADR-0049), as narrow as the grid allows. Streams stay on the ground as it is: they are so many that their channels
 * would make it restless. `undefined` if there is nothing to lower.
 */
export function carveWater(
    grid: ElevationGrid,
    features: readonly LandCoverFeature[],
    style: WaterChannelStyle,
    cliffs: readonly Cliff[] = []
): CarvedTerrain | undefined {
    const { bbox, width, height } = grid;
    const { channelDepth, riverWidth } = style.water;
    if (width < 2 || height < 2 || channelDepth <= 0) return undefined;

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
    const channels = new Channels(samples, channelDepth);
    for (const feature of features) {
        if (feature.type === 'area') {
            if (feature.kind === 'water') channels.area(feature.rings.map((ring) => project(ring, projection)));
        } else if (feature.kind === 'river') {
            channels.line(project(feature.line, projection), riverWidth / 2, false);
        }
    }
    for (const cliff of cliffs) channels.keep(project(cliff.line, projection));
    if (!channels.any) return undefined;

    const values = grid.values.map((value, i) => value - channels.depths[i]!);
    let minElevation = Infinity;
    let maxElevation = -Infinity;
    for (const value of values) {
        if (value < minElevation) minElevation = value;
        if (value > maxElevation) maxElevation = value;
    }
    return {
        grid: { ...grid, values, minElevation, maxElevation },
        depths: channels.depths,
        fine: { mask: channels.fine, errorM: channelDepth * FINE_ERROR_SHARE },
    };
}

/** Collects how deep each terrain sample lies in a channel; where channels meet, the deeper sample counts. */
class Channels {
    readonly depths: Float32Array;
    readonly fine: Uint8Array;
    any = false;

    constructor(
        private readonly samples: MaskGrid,
        private readonly depth: number
    ) {
        this.depths = samples.layer(0);
        this.fine = new Uint8Array(this.depths.length);
    }

    /**
     * A water area (rings combined even-odd): its inside is lowered as a whole, with the bank outside its shore.
     */
    area(rings: readonly (readonly Point2[])[]): void {
        this.samples.fill(this.depths, rings, this.depth);
        for (const ring of rings) this.line(ring, 0, true);
    }

    /** The mesh follows the ground closely along a cliff. */
    keep(line: readonly Point2[]): void {
        const { nx, nz, dx, dz, min } = this.samples;
        const reach = 22;
        for (let k = 0; k + 1 < line.length; k++) {
            const a = line[k]!;
            const b = line[k + 1]!;
            const i0 = Math.max(0, Math.ceil((Math.min(a.x, b.x) - reach - min.x) / dx));
            const i1 = Math.min(nx - 1, Math.floor((Math.max(a.x, b.x) + reach - min.x) / dx));
            const j0 = Math.max(0, Math.ceil((Math.min(a.z, b.z) - reach - min.z) / dz));
            const j1 = Math.min(nz - 1, Math.floor((Math.max(a.z, b.z) + reach - min.z) / dz));
            for (let j = j0; j <= j1; j++) {
                for (let i = i0; i <= i1; i++) {
                    if (distanceToSegment({ x: this.samples.x(i), z: this.samples.z(j) }, a, b) > reach) continue;
                    this.fine[j * nx + i] = 1;
                    this.any = true;
                }
            }
        }
    }

    /** A band of `halfWidth` around a line or closed ring. */
    line(line: readonly Point2[], halfWidth: number, closed: boolean): void {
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
                    const lowered = this.depth * Math.min(1, (bed + bank - distance) / bank);
                    if (lowered > this.depths[sample]!) this.depths[sample] = lowered;
                }
            }
        }
    }
}
