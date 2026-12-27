import type { SkiAreaCatalog } from '@/application/ports/ski-area-catalog';
import type { SnowSeasonRepository } from '@/application/ports/snow-season-repository';
import type { SkiArea } from '@/domain/ski-areas/ski-area';
import type { SkiAreaOverview } from '@/domain/ski-areas/ski-area-list';
import { SNOW_DAY_CM, type SnowReliability, type SnowSeason, type UsualSnowDepth } from '@/domain/ski-areas/snow-reliability';

/*
 * PROTOTYPE: invented snow data, until the sources are decided and the backend delivers them (roadmap M14).
 * `FakeSnowCatalog` then gives way to a field in the responses of the catalog, mapped in `HttpSkiAreaCatalog`, and
 * `FakeSnowSeasonRepository` to an HTTP adapter.
 */

const SEASON_DAYS = 181;
const SEASONS = 20;
const DAY_MS = 86_400_000;
const LOADING_MS = 400;

/** Days with 30 cm of snow by elevation in m, roughly as measured at Austrian stations. */
const DAYS_BY_ELEVATION = [
    [300, 2],
    [700, 12],
    [900, 26],
    [1100, 36],
    [1300, 58],
    [1500, 88],
    [1700, 118],
    [2100, 146],
    [2400, 165],
] as const;

/** Snow depth every ten days from the start of the season: low, median and high, as shares of the largest median. */
const SEASON_SHAPE = {
    lowCm: [0, 0, 0, 0.02, 0.08, 0.09, 0.1, 0.26, 0.31, 0.35, 0.37, 0.41, 0.46, 0.5, 0.48, 0.44, 0.28, 0.1, 0],
    medianCm: [0, 0.01, 0.04, 0.12, 0.22, 0.29, 0.4, 0.44, 0.51, 0.7, 0.8, 0.88, 0.94, 1, 0.95, 0.85, 0.78, 0.61, 0.54],
    highCm: [0.01, 0.07, 0.15, 0.27, 0.43, 0.61, 0.78, 0.93, 1.01, 1.17, 1.36, 1.36, 1.38, 1.33, 1.36, 1.39, 1.37, 1.18, 1.04],
} as const;

/** Adds an invented rating to the ski areas of another catalog. */
export class FakeSnowCatalog implements SkiAreaCatalog {
    constructor(private readonly catalog: SkiAreaCatalog) {}

    async search(query: string, limit: number, signal?: AbortSignal): Promise<SkiArea[]> {
        return (await this.catalog.search(query, limit, signal)).map(rateArea);
    }

    async get(id: string): Promise<SkiArea> {
        return rateArea(await this.catalog.get(id));
    }

    async list(): Promise<SkiAreaOverview[]> {
        return (await this.catalog.list()).map((area) => rated(area, area.location.lat));
    }
}

/** An invented season that fits the rating of the ski area. */
export class FakeSnowSeasonRepository implements SnowSeasonRepository {
    constructor(
        private readonly catalog: Pick<SkiAreaCatalog, 'get'>,
        private readonly now: () => Date = () => new Date()
    ) {}

    async snowSeason(skiAreaId: string): Promise<SnowSeason | undefined> {
        const [area] = await Promise.all([this.catalog.get(skiAreaId), new Promise((resolve) => setTimeout(resolve, LOADING_MS))]);
        const { snowReliability, bbox } = area;
        if (!snowReliability) return undefined;
        const usual = usualDepths(snowReliability.daysPerSeason);
        const startsOn = seasonStart(this.now(), bbox.minLat < 0);
        const year = Number(startsOn.slice(0, 4));
        const today = Math.floor((this.now().getTime() - Date.parse(startsOn)) / DAY_MS);
        return {
            startsOn,
            usual,
            currentCm: currentDepths(usual.slice(0, today + 1), randomOf(skiAreaId)),
            firstWinter: winterName(year - SEASONS),
            lastWinter: winterName(year - 1),
            provider: { name: 'Example data, not real' },
        };
    }
}

const rateArea = (area: SkiArea): SkiArea => rated(area, (area.bbox.minLat + area.bbox.maxLat) / 2);

function rated<T extends Pick<SkiArea, 'id' | 'statistics'>>(area: T, lat: number): T & { snowReliability?: SnowReliability } {
    const { minElevationM: min, maxElevationM: max } = area.statistics ?? {};
    if (min === undefined || max === undefined) return area;
    // the upper part counts, and the snow line sinks towards the poles
    const elevationM = min + (max - min) * 0.6 + (Math.abs(lat) - 47) * 100;
    const daysPerSeason = Math.round(Math.min(178, Math.max(0, daysAt(elevationM) + (randomOf(area.id)() - 0.5) * 24)));
    const reliableSeasons = Math.round(SEASONS / (1 + Math.exp((100 - daysPerSeason) / 17)));
    return { ...area, snowReliability: { daysPerSeason, reliableSeasons, seasons: SEASONS } };
}

function daysAt(elevationM: number): number {
    const next = DAYS_BY_ELEVATION.findIndex(([elevation]) => elevation >= elevationM);
    if (next === -1) return DAYS_BY_ELEVATION.at(-1)![1];
    if (next === 0) return DAYS_BY_ELEVATION[0][1];
    const [[low, lowDays], [high, highDays]] = [DAYS_BY_ELEVATION[next - 1]!, DAYS_BY_ELEVATION[next]!];
    return lowDays + ((highDays - lowDays) * (elevationM - low)) / (high - low);
}

/** The shape of the season, scaled so that the median reaches 30 cm on as many days as the rating says. */
function usualDepths(daysPerSeason: number): UsualSnowDepth[] {
    const at = (key: keyof typeof SEASON_SHAPE, day: number): number => {
        const step = Math.min(17, Math.floor(day / 10));
        const [from, to] = [SEASON_SHAPE[key][step]!, SEASON_SHAPE[key][step + 1]!];
        return from + (to - from) * (day / 10 - step);
    };
    const days = Array.from({ length: SEASON_DAYS }, (_, day) => day);
    const highestFirst = days.map((day) => at('medianCm', day)).sort((a, b) => b - a);
    const threshold = highestFirst[Math.min(SEASON_DAYS - 1, daysPerSeason)]!;
    const peakCm = Math.min(420, SNOW_DAY_CM / Math.max(threshold, 0.05)) * Math.min(1, (daysPerSeason + 5) / 25);
    return days.map((day) => ({
        lowCm: at('lowCm', day) * peakCm,
        medianCm: at('medianCm', day) * peakCm,
        highCm: at('highCm', day) * peakCm,
    }));
}

/** Follows the usual depth in its own way: snowfalls, and settling in between. */
function currentDepths(usual: readonly UsualSnowDepth[], random: () => number): number[] {
    const strength = 0.5 + random() * 1.1;
    let depth = 0;
    return usual.map(({ medianCm }) => {
        const missing = medianCm * strength * 1.15 - depth;
        depth = missing > 0 && random() < 0.22 ? depth + missing * (0.6 + random() * 0.7) : depth * 0.985;
        return depth;
    });
}

/** The start of the current season, or of the last one between two seasons. */
function seasonStart(now: Date, isSouthern: boolean): string {
    const month = isSouthern ? 4 : 10;
    const year = now.getUTCMonth() >= month ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
    return `${year}-${String(month + 1).padStart(2, '0')}-01`;
}

const winterName = (year: number): string => `${year}/${String((year + 1) % 100).padStart(2, '0')}`;

/** Always the same numbers from 0 to 1 for a ski area. */
function randomOf(id: string): () => number {
    let state = 2166136261;
    for (const char of id) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
    return () => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
