import type { SnowHistory, SnowStation } from '@/application/ports/snow-history';
import type { MonthlySnowDays } from '@/domain/snow-reliability';

/** A depth for every day from November to April of the winters that began in these years. */
export function depthsOfWinters(years: readonly number[], depthOf: (year: number) => number): Map<string, number> {
    const depths = new Map<string, number>();
    for (const year of years) {
        for (let day = 0; day < 181; day++) depths.set(new Date(Date.UTC(year, 10, 1 + day)).toISOString().slice(0, 10), depthOf(year));
    }
    return depths;
}

export const snowStation = (overrides: Partial<SnowStation> & Pick<SnowStation, 'id'>): SnowStation => ({
    station: `Station ${overrides.id}`,
    location: { lon: 9.85, lat: 47.25 },
    elevationM: 1500,
    provider: { name: 'Fake', url: 'https://snow.example/' },
    ...overrides,
});

export class FakeSnowHistory implements SnowHistory {
    archive = '';
    reads = 0;

    constructor(private readonly records: readonly { station: SnowStation; depths: ReadonlyMap<string, number> }[]) {}

    stations(): SnowStation[] {
        this.reads++;
        return this.records.map(({ station }) => station);
    }

    archiveVersion(): string {
        return this.archive;
    }

    snowDaysByMonth(stationId: number, from: string, minDepthCm: number): MonthlySnowDays[] {
        const months = new Map<string, { month: string; measuredDays: number; snowDays: number }>();
        for (const [day, depth] of this.depthsByDay(stationId, from)) {
            const month = day.slice(0, 7);
            const { measuredDays, snowDays } = months.get(month) ?? { measuredDays: 0, snowDays: 0 };
            months.set(month, { month, measuredDays: measuredDays + 1, snowDays: snowDays + (depth >= minDepthCm ? 1 : 0) });
        }
        return [...months.values()];
    }

    depthsByDay(stationId: number, from: string): Map<string, number> {
        const depths = this.records.find(({ station }) => station.id === stationId)?.depths ?? new Map<string, number>();
        return new Map([...depths].filter(([day]) => day >= from));
    }
}
