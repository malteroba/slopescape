import { MICRO_DEGREES_PER_DEGREE, type Polyline, type SkiAreaFeatures, type SkiLift, type SkiRun } from './ski-feature';

/** Distance to a lift within which a point of a run counts as lying along it, in metres. */
const ALONG_LIFT_M = 15;
/** Share of a run's length that must lie along lifts for it to be dropped. */
const ALONG_LIFT_SHARE = 0.9;
/** Spacing of the points tested along a run, in metres. */
const SAMPLE_SPACING_M = 10;
const METRES_PER_DEGREE_LAT = 111_320;

interface Metres {
    x: number;
    y: number;
}

/**
 * The features without line runs that only follow lifts: OpenSkiData turns piste route relations into runs including
 * their lift members (e.g. the "Tauernrunde" in Obertauern), which would be drawn as pistes right below the lifts.
 * Dropped are runs without a difficulty, not mapped as areas, with at least 90 % of their length within 15 m of a lift.
 */
export function withoutRunsAlongLifts(features: SkiAreaFeatures): SkiAreaFeatures {
    if (features.lifts.length === 0) return features;
    const origin = firstPoint(features.lifts);
    if (!origin) return features;
    const toMetres = metresFrom(origin);
    const lifts = features.lifts.flatMap((lift: SkiLift) => lift.lines.map((line) => points(line, toMetres)));
    const runs = features.runs.filter((run) => !alongLifts(run, lifts, toMetres));
    return runs.length === features.runs.length ? features : { ...features, runs };
}

function alongLifts(run: SkiRun, lifts: readonly Metres[][], toMetres: (lon: number, lat: number) => Metres): boolean {
    if (run.difficulty !== undefined || run.isArea) return false;
    const samples = run.lines.flatMap((line) => resample(points(line, toMetres)));
    if (samples.length === 0) return false;
    const along = samples.filter((p) => lifts.some((lift) => distanceToLine(p, lift) <= ALONG_LIFT_M)).length;
    return along >= samples.length * ALONG_LIFT_SHARE;
}

function firstPoint(lifts: readonly SkiLift[]): { lon: number; lat: number } | undefined {
    for (const lift of lifts) {
        for (const line of lift.lines) {
            if (line.length >= 2) return { lon: line[0]! / MICRO_DEGREES_PER_DEGREE, lat: line[1]! / MICRO_DEGREES_PER_DEGREE };
        }
    }
    return undefined;
}

/** Local equirectangular metres around `origin`; exact enough within one ski area. */
function metresFrom(origin: { lon: number; lat: number }): (lon: number, lat: number) => Metres {
    const perDegreeLon = METRES_PER_DEGREE_LAT * Math.cos((origin.lat * Math.PI) / 180);
    return (lon, lat) => ({ x: (lon - origin.lon) * perDegreeLon, y: (lat - origin.lat) * METRES_PER_DEGREE_LAT });
}

function points(line: Polyline, toMetres: (lon: number, lat: number) => Metres): Metres[] {
    const result: Metres[] = [];
    for (let i = 0; i + 1 < line.length; i += 2)
        result.push(toMetres(line[i]! / MICRO_DEGREES_PER_DEGREE, line[i + 1]! / MICRO_DEGREES_PER_DEGREE));
    return result;
}

/** Points every `SAMPLE_SPACING_M` along the line, both ends included, so long segments weigh by their length. */
function resample(line: readonly Metres[]): Metres[] {
    if (line.length === 0) return [];
    const samples: Metres[] = [];
    for (let i = 0; i + 1 < line.length; i++) {
        const a = line[i]!;
        const b = line[i + 1]!;
        const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / SAMPLE_SPACING_M));
        for (let k = 0; k < steps; k++) samples.push({ x: a.x + ((b.x - a.x) * k) / steps, y: a.y + ((b.y - a.y) * k) / steps });
    }
    samples.push(line[line.length - 1]!);
    return samples;
}

function distanceToLine(p: Metres, line: readonly Metres[]): number {
    if (line.length === 1) return Math.hypot(p.x - line[0]!.x, p.y - line[0]!.y);
    let best = Infinity;
    for (let i = 0; i + 1 < line.length; i++) {
        const a = line[i]!;
        const b = line[i + 1]!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const length2 = dx * dx + dy * dy;
        const t = length2 > 0 ? Math.min(Math.max(((p.x - a.x) * dx + (p.y - a.y) * dy) / length2, 0), 1) : 0;
        best = Math.min(best, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy));
    }
    return best;
}
