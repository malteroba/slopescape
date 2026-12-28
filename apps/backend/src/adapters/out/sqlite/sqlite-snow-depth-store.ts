import type { StatementSync } from 'node:sqlite';
import type { SnowDepthStore } from '@/application/ports/snow-depth-store';
import { type SnowMeasurement, measuringDay } from '@/domain/snow-depth';
import type { SqliteDatabase } from './sqlite-database';

// The conditions keep what is unchanged from being written: the same values come again with every visitor.
const SAVE_STATION = `
    INSERT INTO station (network, code, name, lon, lat, elevation_m, provider_name, provider_url)
    VALUES (:network, :code, :name, :lon, :lat, :elevationM, :providerName, :providerUrl)
    ON CONFLICT (network, code) DO UPDATE SET
        name = excluded.name, lon = excluded.lon, lat = excluded.lat, elevation_m = excluded.elevation_m,
        provider_name = excluded.provider_name, provider_url = excluded.provider_url
    WHERE (name, lon, lat, elevation_m, provider_name, provider_url)
        IS NOT (excluded.name, excluded.lon, excluded.lat, excluded.elevation_m, excluded.provider_name, excluded.provider_url)`;
/** A value of the same time replaces the former one: the operator has corrected it. */
const SAVE_DEPTH = `
    INSERT INTO snow_depth (station_id, day, depth_cm, measured_at)
    VALUES ((SELECT id FROM station WHERE network = :network AND code = :code), :day, :depthCm, :measuredAt)
    ON CONFLICT (station_id, day) DO UPDATE SET depth_cm = excluded.depth_cm, measured_at = excluded.measured_at
    WHERE excluded.measured_at > measured_at OR (excluded.measured_at = measured_at AND excluded.depth_cm <> depth_cm)`;

/** Stores snow depths in whole centimetres, times in seconds since 1970. */
export class SqliteSnowDepthStore implements SnowDepthStore {
    private readonly saveStation: StatementSync;
    private readonly saveDepth: StatementSync;

    constructor(private readonly database: SqliteDatabase) {
        this.saveStation = database.prepare(SAVE_STATION);
        this.saveDepth = database.prepare(SAVE_DEPTH);
    }

    save(network: string, measurements: readonly SnowMeasurement[]): void {
        if (measurements.length === 0) return;
        this.database.transaction(() => {
            for (const measurement of measurements) this.saveOne(network, measurement);
        });
    }

    private saveOne(network: string, measurement: SnowMeasurement): void {
        const { stationId: code, station: name, location, elevationM, depthCm, measuredAt, provider } = measurement;
        this.saveStation.run({
            network,
            code,
            name,
            lon: location.lon,
            lat: location.lat,
            elevationM,
            providerName: provider.name,
            providerUrl: provider.url,
        });
        this.saveDepth.run({
            network,
            code,
            day: measuringDay(measurement),
            depthCm: Math.round(depthCm),
            measuredAt: Math.floor(measuredAt.getTime() / 1000),
        });
    }
}
