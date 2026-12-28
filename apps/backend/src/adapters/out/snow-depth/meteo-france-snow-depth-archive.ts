import { z } from 'zod';
import { HttpStatusError, JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import { numberIn } from '@/adapters/out/http/semicolon-table';
import type { SnowDepthArchive } from '@/application/ports/snow-depth-archive';
import type { GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { METEO_FRANCE_ID, METEO_FRANCE_URL, meteoFranceName, readObservers } from './meteo-france-stations';

const FOLDER = 'data/synchro_ftp/BASE/QUOT/';
/** Up to two files with all stations of a department: `Q_73_previous-1950-2024_autres-parametres.csv.gz` and `Q_73_latest-2025-2026_…`. */
const FILE = /<Key>([^<]*\/Q_(\d+)_(?:previous|latest)-(\d{4}-(\d{4}))_autres-parametres\.csv\.gz)<\/Key>/g;
/** With mountains and ski areas: Alps, Jura, Vosges, Massif Central, Pyrenees and Corsica (20). The files of all 96 are 0.5 GB. */
const DEPARTMENTS: ReadonlySet<string> = new Set(
    '04 05 06 26 38 73 74 84 01 25 39 67 68 70 88 90 07 12 15 30 42 43 48 63 09 11 31 64 65 66 20'.split(' ')
);
const COLUMNS = ['NUM_POSTE', 'NOM_USUEL', 'LAT', 'LON', 'ALTI', 'AAAAMMJJ', 'NEIGETOT06', 'QNEIGETOT06'] as const;
/** Quality code of values that the check found doubtful. */
const DOUBTFUL = '2';
/** The files have up to 11 MB. */
const RETRY = { attempts: 3, baseDelayMs: 5_000, timeoutMs: 60_000 };
const PART_SIZE = 20_000;
const DAY_MS = 24 * 60 * 60 * 1000;

type Station = Omit<SnowMeasurement, 'depthCm' | 'measuredAt'>;

/**
 * Checked daily values of the climatological stations of Météo-France, among them the observers that also report the current snow
 * depth. Those are numbered as there, the others by the eight digits of the archive. (The yearly files of the current values go
 * back as well, but only cover the season of the ski areas: hardly any station has a complete December.)
 */
export class MeteoFranceSnowDepthArchive implements SnowDepthArchive {
    readonly id = METEO_FRANCE_ID;
    private readonly client: JsonClient;

    constructor(
        options: JsonClientOptions,
        private readonly now: () => number = Date.now
    ) {
        this.client = new JsonClient(this.id, { ...options, retry: { ...RETRY, ...options.retry } });
    }

    /** The years of the files, `1950-2024,2025-2026`. */
    async readEdition(): Promise<string> {
        const files = await this.readListing();
        return [...new Set(files.map(({ years }) => years))].toSorted().join();
    }

    async *read(area: GeoArea, from: Date): AsyncGenerator<SnowMeasurement[]> {
        const files = (await this.readListing()).filter(({ lastYear }) => lastYear >= from.getUTCFullYear());
        const observers = await this.readObservedStations();
        /** `undefined` for one outside the area. */
        const stations = new Map<string, Station | undefined>();
        const stationOf = (row: readonly string[]): Station | undefined => {
            const [number = ''] = row;
            if (!stations.has(number)) {
                const station = observers.get(number) ?? toStation(row);
                stations.set(number, station && area.contains(station.location) ? station : undefined);
            }
            return stations.get(number);
        };
        const fromDay = from.toISOString().slice(0, 10).replaceAll('-', '');
        for (const { url } of files) {
            try {
                yield* this.readFile(url, stationOf, fromDay);
            } catch (reason) {
                if (reason instanceof HttpStatusError) throw reason;
                // a transfer that broke off, which the client does not repeat; days that come again do no harm
                yield* this.readFile(url, stationOf, fromDay);
            }
        }
    }

    /** The names of the files hold their years, which change every January. */
    private async readListing(): Promise<{ url: string; years: string; lastYear: number }[]> {
        const url = `${METEO_FRANCE_URL}/?list-type=2&prefix=${FOLDER}Q_`;
        const xml = await this.client.read(url, z.string(), (response) => response.text());
        const files = [...xml.matchAll(FILE)]
            .filter(([, , department = '']) => DEPARTMENTS.has(department))
            .map(([, key, , years = '', lastYear]) => ({ url: `${METEO_FRANCE_URL}/${key}`, years, lastYear: Number(lastYear) }));
        if (files.length === 0) throw new Error(`No files listed at ${url}`);
        return files;
    }

    /** The stations of the current values by their number in the archive. Early in January some are only in the file of last year. */
    private async readObservedStations(): Promise<Map<string, Station>> {
        const year = new Date(this.now() - DAY_MS).getUTCFullYear();
        const newest = new Map<string, SnowMeasurement>();
        for (const someYear of [year - 1, year]) {
            for (const { climateNumber, measurement } of await readObservers(this.client, someYear)) {
                if (!climateNumber || (newest.get(climateNumber)?.measuredAt ?? 0) > measurement.measuredAt) continue;
                newest.set(climateNumber, measurement);
            }
        }
        return new Map(
            [...newest].map(([number, { stationId, station, location, elevationM, provider }]) => [
                number,
                { stationId, station, location, elevationM, provider },
            ])
        );
    }

    /** @throws if a column is missing. */
    private async *readFile(
        url: string,
        stationOf: (row: readonly string[]) => Station | undefined,
        fromDay: string
    ): AsyncGenerator<SnowMeasurement[]> {
        let indices: number[] | undefined;
        let part: SnowMeasurement[] = [];
        for await (const lines of this.client.readLines(url, { gzipped: true })) {
            if (!indices) {
                const header = lines.shift()?.trimEnd().split(';');
                if (!header) continue;
                indices = COLUMNS.map((column) => header.indexOf(column));
                if (indices.includes(-1)) throw new Error(`Unexpected columns in ${url}: ${header.join(';')}`);
            }
            const wanted = indices;
            const dayColumn = wanted[COLUMNS.indexOf('AAAAMMJJ')] ?? 0;
            for (const line of lines) {
                // first, as most rows are decades old
                if ((line.split(';', dayColumn + 1)[dayColumn] ?? '') < fromDay) continue;
                const cells = line.trimEnd().split(';');
                const row = wanted.map((i) => cells[i] ?? '');
                const [, , , , , day = '', depth, quality] = row;
                const depthCm = numberIn(depth);
                if (depthCm === undefined || quality === DOUBTFUL) continue;
                const station = stationOf(row);
                // measured at 6:00 UTC
                const measuredAt = new Date(`${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}T06:00:00Z`);
                if (station) part.push({ ...station, depthCm, measuredAt });
            }
            if (part.length >= PART_SIZE) {
                yield part;
                part = [];
            }
        }
        yield part;
    }
}

function toStation([number, name, latCell, lonCell, elevation]: readonly string[]): Station | undefined {
    const lat = numberIn(latCell);
    const lon = numberIn(lonCell);
    const elevationM = numberIn(elevation);
    if (!number || !name || lat === undefined || lon === undefined || elevationM === undefined) return undefined;
    return {
        stationId: number,
        station: meteoFranceName(name),
        location: { lon, lat },
        elevationM,
        provider: { name: 'Météo-France', url: 'https://www.data.gouv.fr/datasets/donnees-climatologiques-de-base-quotidiennes' },
    };
}
