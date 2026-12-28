import { JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import type { SnowDepthSource } from '@/application/ports/snow-depth-source';
import { BoundingBox, type GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { AVALANCHE_REPORT_ID, readAvalancheReportStations } from './avalanche-report-stations';

/** Snow depths of the avalanche warning services in Austria and South Tyrol with an open licence (raw data, not checked by them). */
export class AvalancheReportSnowDepthSource implements SnowDepthSource {
    readonly id = AVALANCHE_REPORT_ID;
    readonly attribution =
        'Snow depths: Lawinenwarndienst des Landes Tirol; Lawinenwarndienst der Autonomen Provinz Bozen; Lawinenwarndienst Kärnten, ' +
        'Amt der Kärntner Landesregierung; Land Salzburg, Lawinenwarndienst Salzburg; Lawinenwarndienst Steiermark, Amt der ' +
        'Steiermärkischen Landesregierung; Hydrographischer Dienst Tirol (each CC BY 4.0)';
    readonly publishes = 'hourly';
    readonly coverage = BoundingBox.create(10.0, 46.2, 16.2, 47.9);
    private readonly client: JsonClient;

    constructor(options: JsonClientOptions) {
        this.client = new JsonClient(this.id, options);
    }

    async readLatest(area: GeoArea): Promise<SnowMeasurement[]> {
        const stations = await readAvalancheReportStations(this.client);
        return stations.map(({ current }) => current).filter(({ location }) => area.contains(location));
    }
}
