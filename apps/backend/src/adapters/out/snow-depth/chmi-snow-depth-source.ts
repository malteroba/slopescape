import { z } from 'zod';
import { JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import type { SnowDepthSource } from '@/application/ports/snow-depth-source';
import { BoundingBox, type GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { CHMI_BASE_URL, CHMI_ID, type ChmiStation, chmiMeasurement, readChmiStations } from './chmi-stations';
import { readStations } from './read-stations';

const DAILY_URL = `${CHMI_BASE_URL}/recent/data/daily/`;
/** `dly-0-20000-0-11406-202612.json`: all elements of a station in a month up to the day before. */
const FILE = /href="(dly-([\w-]+)-\d{6}\.json)"/g;

const monthSchema = z.object({
    data: z.object({
        data: z.object({
            header: z.literal('STATION,ELEMENT,VTYPE,DT,VAL,FLAG,QUALITY'),
            values: z.array(
                z.tuple([z.string(), z.string(), z.string(), z.string(), z.union([z.string(), z.number()]), z.string(), z.unknown()])
            ),
        }),
    }),
});

/** Snow depths that the stations of the Czech weather service ČHMÚ measure in the morning, published the day after. */
export class ChmiSnowDepthSource implements SnowDepthSource {
    readonly id = CHMI_ID;
    readonly attribution = 'Snow depths: ČHMÚ (CC BY 4.0)';
    readonly publishes = 'daily';
    readonly coverage = BoundingBox.create(12, 48.5, 18.9, 51.1);
    private readonly client: JsonClient;

    constructor(options: JsonClientOptions) {
        this.client = new JsonClient(this.id, options);
    }

    async readLatest(area: GeoArea): Promise<SnowMeasurement[]> {
        const files = await this.readListing();
        const stations = (await readChmiStations(this.client, area)).filter(({ id }) => files.has(id));
        return readStations(stations, (station) => this.readStation(station, files.get(station.id) ?? ''));
    }

    /** The newest file of each open station. */
    private async readListing(): Promise<Map<string, string>> {
        const html = await this.client.read(DAILY_URL, z.string(), (response) => response.text());
        const files = new Map<string, string>();
        for (const [, file = '', id = ''] of html.matchAll(FILE)) {
            if (file > (files.get(id) ?? '')) files.set(id, file);
        }
        if (files.size === 0) throw new Error(`No files listed at ${DAILY_URL}`);
        return files;
    }

    /** The newest value, if there is one in the month. */
    private async readStation(station: ChmiStation, file: string): Promise<SnowMeasurement[]> {
        const { data } = await this.client.read(DAILY_URL + file, monthSchema);
        return data.data.values
            .flatMap(([, element, , time, depth, flag]) => {
                const measurement = element === 'SCE' ? chmiMeasurement(station, time, depth, flag) : undefined;
                return measurement ? [measurement] : [];
            })
            .sort((a, b) => a.measuredAt.getTime() - b.measuredAt.getTime())
            .slice(-1);
    }
}
