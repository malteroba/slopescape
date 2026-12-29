import { HttpStatusError, JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import type { SnowDepthArchive } from '@/application/ports/snow-depth-archive';
import type { GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { readEachStation } from './read-stations';
import { SMHI_ID, type SmhiStation, readSmhiDepths, readSmhiStations } from './smhi-stations';

/** Patient, as nobody waits and a station that is left out is not read again. */
const RETRY = { attempts: 3, baseDelayMs: 5_000, timeoutMs: 60_000 };
const NOT_FOUND = 404;

/** The past winters of the stations of the Swedish weather service SMHI, also of closed ones: up to two files for each. */
export class SmhiSnowDepthArchive implements SnowDepthArchive {
    readonly id = SMHI_ID;
    readonly isSparse = true;
    private readonly client: JsonClient;

    constructor(options: JsonClientOptions) {
        this.client = new JsonClient(this.id, { ...options, retry: { ...RETRY, ...options.retry } });
    }

    async *read(area: GeoArea, from: Date): AsyncGenerator<SnowMeasurement[]> {
        const stations = (await readSmhiStations(this.client)).filter(
            ({ lastValueAt, location }) => lastValueAt >= from.getTime() && area.contains(location)
        );
        yield* readEachStation(stations, (station) => this.readStation(station, from.toISOString().slice(0, 10)));
    }

    /** Both files have the days of about a month; the checked values count. */
    private async readStation(station: SmhiStation, fromDay: string): Promise<SnowMeasurement[]> {
        const checked = await this.readChecked(station, fromDay);
        if (!station.isActive) return checked;
        const lastCheckedAt = checked.at(-1)?.measuredAt.getTime() ?? 0;
        const recent = await readSmhiDepths(this.client, station, 'latest-months', fromDay);
        return [...checked, ...recent.filter(({ measuredAt }) => measuredAt.getTime() > lastCheckedAt)];
    }

    /** None at a station that was opened in the last months. */
    private async readChecked(station: SmhiStation, fromDay: string): Promise<SnowMeasurement[]> {
        try {
            return await readSmhiDepths(this.client, station, 'corrected-archive', fromDay);
        } catch (reason) {
            if (reason instanceof HttpStatusError && reason.status === NOT_FOUND) return [];
            throw reason;
        }
    }
}
