import type { StatementSync } from 'node:sqlite';
import type { SnowHistory, SnowStation } from '@/application/ports/snow-history';
import type { MonthlySnowDays } from '@/domain/snow-reliability';
import type { SqliteDatabase } from './sqlite-database';

/** Reads the values that `SqliteSnowDepthStore` has written. */
export class SqliteSnowHistory implements SnowHistory {
    private readonly allStations: StatementSync;
    private readonly archives: StatementSync;
    private readonly months: StatementSync;
    private readonly depths: StatementSync;

    constructor(database: SqliteDatabase) {
        this.allStations = database.prepare('SELECT id, name, lon, lat, elevation_m, provider_name, provider_url FROM station');
        this.archives = database.prepare('SELECT network, imported_from FROM snow_depth_archive ORDER BY network');
        this.months = database.prepare(`
            SELECT substr(day, 1, 7) AS month, COUNT(*) AS measured, SUM(depth_cm >= :minDepthCm) AS snow
            FROM snow_depth WHERE station_id = :stationId AND day >= :from GROUP BY 1`);
        this.depths = database.prepare('SELECT day, depth_cm FROM snow_depth WHERE station_id = :stationId AND day >= :from');
    }

    stations(): SnowStation[] {
        return this.allStations.all().map((row) => ({
            id: Number(row.id),
            station: String(row.name),
            location: { lon: Number(row.lon), lat: Number(row.lat) },
            elevationM: Number(row.elevation_m),
            provider: { name: String(row.provider_name), url: String(row.provider_url) },
        }));
    }

    archiveVersion(): string {
        return this.archives
            .all()
            .map((row) => `${String(row.network)}:${String(row.imported_from)}`)
            .join();
    }

    snowDaysByMonth(stationId: number, from: string, minDepthCm: number): MonthlySnowDays[] {
        return this.months
            .all({ stationId, from, minDepthCm })
            .map((row) => ({ month: String(row.month), measuredDays: Number(row.measured), snowDays: Number(row.snow) }));
    }

    depthsByDay(stationId: number, from: string): Map<string, number> {
        return new Map(this.depths.all({ stationId, from }).map((row) => [String(row.day), Number(row.depth_cm)]));
    }
}
