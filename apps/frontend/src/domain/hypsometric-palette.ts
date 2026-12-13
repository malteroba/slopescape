export type Rgb = readonly [r: number, g: number, b: number];

export interface ColorStop {
    elevation: number;
    color: Rgb;
}

const DEFAULT_STOPS: ColorStop[] = [
    { elevation: 500, color: [0.33, 0.55, 0.3] },
    { elevation: 1200, color: [0.45, 0.6, 0.35] },
    { elevation: 1800, color: [0.6, 0.55, 0.45] },
    { elevation: 2300, color: [0.65, 0.63, 0.6] },
    { elevation: 2800, color: [0.95, 0.95, 0.97] },
];

export class HypsometricPalette {
    private readonly stops: ColorStop[];

    constructor(stops: ColorStop[] = DEFAULT_STOPS) {
        if (stops.length === 0) {
            throw new Error('HypsometricPalette needs at least one colour stop.');
        }
        this.stops = [...stops].sort((a, b) => a.elevation - b.elevation);
    }

    colorAt(elevation: number): Rgb {
        const rgb = new Float32Array(3);
        this.writeColor(elevation, rgb, 0);
        return [rgb[0]!, rgb[1]!, rgb[2]!];
    }

    /** Writes the colour at `elevation` into `out` from `offset` on, without allocating (for whole grids). */
    writeColor(elevation: number, out: Float32Array, offset: number): void {
        const stops = this.stops;
        const first = stops[0]!;
        const last = stops[stops.length - 1]!;
        if (elevation <= first.elevation || elevation >= last.elevation) {
            const { color } = elevation <= first.elevation ? first : last;
            out[offset] = color[0];
            out[offset + 1] = color[1];
            out[offset + 2] = color[2];
            return;
        }
        let upperIndex = 1;
        while (stops[upperIndex]!.elevation < elevation) upperIndex++;
        const lower = stops[upperIndex - 1]!;
        const upper = stops[upperIndex]!;
        const t = (elevation - lower.elevation) / (upper.elevation - lower.elevation);
        for (let i = 0; i < 3; i++) out[offset + i] = lower.color[i]! + (upper.color[i]! - lower.color[i]!) * t;
    }
}
