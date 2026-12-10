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
        const first = this.stops[0]!;
        const last = this.stops[this.stops.length - 1]!;
        if (elevation <= first.elevation) return first.color;
        if (elevation >= last.elevation) return last.color;
        const upperIndex = this.stops.findIndex((s) => s.elevation >= elevation);
        const lower = this.stops[upperIndex - 1]!;
        const upper = this.stops[upperIndex]!;
        const t = (elevation - lower.elevation) / (upper.elevation - lower.elevation);
        return [0, 1, 2].map((i) => lower.color[i]! + (upper.color[i]! - lower.color[i]!) * t) as unknown as Rgb;
    }
}
