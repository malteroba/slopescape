import type { SnowDepthSource } from '@/application/ports/snow-depth-source';
import type { ArchiveImport, SnowDepthStore } from '@/application/ports/snow-depth-store';
import type { WeatherForecastSource } from '@/application/ports/weather-forecast-source';
import { BoundingBox } from '@/domain/bounding-box';
import type { PublishingInterval, SnowMeasurement, StoredSnowMeasurement } from '@/domain/snow-depth';
import type { PointForecast } from '@/domain/weather-forecast';

export const NOW = new Date('2026-12-24T12:00:00Z');

export const measurement = (overrides: Partial<SnowMeasurement> = {}): SnowMeasurement => ({
    stationId: '1',
    station: 'Uga',
    location: { lon: 9.86, lat: 47.25 },
    elevationM: 1800,
    depthCm: 85,
    measuredAt: new Date('2026-12-24T11:00:00Z'),
    provider: { name: 'Fake', url: 'https://snow.example/' },
    ...overrides,
});

export class FakeSnowDepthSource implements SnowDepthSource {
    publishes: PublishingInterval = 'hourly';
    calls = 0;

    constructor(
        readonly id: string,
        private readonly answer: readonly SnowMeasurement[] | Error,
        readonly coverage: BoundingBox = BoundingBox.create(5, 45, 15, 50)
    ) {}

    async readLatest(): Promise<SnowMeasurement[]> {
        this.calls++;
        if (this.answer instanceof Error) throw this.answer;
        return [...this.answer];
    }
}

/** Keeps what was saved last, regardless of place and age. */
export class FakeSnowDepthStore implements SnowDepthStore {
    private readonly imported = new Map<string, ArchiveImport & { checkedAt: Date }>();
    private readonly networks = new Map<string, { measurements: readonly SnowMeasurement[]; collectedAt: Date | undefined }>();

    save(network: string, measurements: readonly SnowMeasurement[], collectedAt: Date): void {
        this.networks.set(network, { measurements, collectedAt });
    }

    add(network: string, measurements: readonly SnowMeasurement[]): void {
        const former = this.networks.get(network);
        this.networks.set(network, { measurements: [...(former?.measurements ?? []), ...measurements], collectedAt: former?.collectedAt });
    }

    archiveImport(network: string): (ArchiveImport & { checkedAt: Date }) | undefined {
        return this.imported.get(network);
    }

    markImported(network: string, archiveImport: ArchiveImport): void {
        this.imported.set(network, { ...archiveImport, checkedAt: archiveImport.importedAt });
    }

    markChecked(network: string, checkedAt: Date): void {
        const former = this.imported.get(network);
        if (former) this.imported.set(network, { ...former, checkedAt });
    }

    collectedAt(network: string): Date | undefined {
        return this.networks.get(network)?.collectedAt;
    }

    findLatest(network: string): StoredSnowMeasurement[] {
        return (this.networks.get(network)?.measurements ?? []).map((each) => ({ ...each, seasonDays: 1 }));
    }
}

export class FakeForecastSource implements WeatherForecastSource {
    readonly provider = { name: 'Fake', url: 'https://weather.example/' };
    readonly asked: (readonly number[])[] = [];
    error: Error | undefined;

    async read(_point: unknown, elevationsM: readonly number[]): Promise<PointForecast[]> {
        this.asked.push(elevationsM);
        if (this.error) throw this.error;
        return (elevationsM.length > 0 ? elevationsM : [1200]).map((elevationM, i) => ({
            elevationM,
            days: [{ date: '2026-12-24', snowfallCm: 12.34 / (i + 1), rainMm: 1.26 * i }],
            hours: [
                {
                    time: '2026-12-24T12:00',
                    cloudCoverPercent: 80,
                    freezingLevelM: 1500.4,
                    temperatures: new Map([
                        [925, { elevationM: 800.4, celsius: 4.56 }],
                        [700, { elevationM: 3000, celsius: -10 }],
                    ]),
                },
            ],
        }));
    }
}
