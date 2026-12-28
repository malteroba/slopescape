import type { StatementSync } from 'node:sqlite';
import type { ArchiveImport, SnowDepthStore } from '@/application/ports/snow-depth-store';
import type { BoundingBox } from '@/domain/bounding-box';
import { type SnowMeasurement, type StoredSnowMeasurement, measuringDay } from '@/domain/snow-depth';
import type { SqliteDatabase } from './sqlite-database';

// The conditions keep what is unchanged from being written: the same values come again with every collection.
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

const SAVE_COLLECTION = `
    INSERT INTO snow_depth_collection (network, collected_at) VALUES (:network, :collectedAt)
    ON CONFLICT (network) DO UPDATE SET collected_at = excluded.collected_at`;
const SAVE_ARCHIVE = `
    INSERT INTO snow_depth_archive (network, imported_from, imported_at, edition, checked_at)
    VALUES (:network, :from, :importedAt, :edition, :importedAt)
    ON CONFLICT (network) DO UPDATE SET imported_from = excluded.imported_from, imported_at = excluded.imported_at,
        edition = excluded.edition, checked_at = excluded.checked_at`;
const FIND_LATEST = `
    SELECT code, name, lon, lat, elevation_m, provider_name, provider_url, depth_cm, measured_at,
        (SELECT COUNT(*) FROM snow_depth WHERE station_id = station.id AND day >= :seasonStart) AS season_days
    FROM station JOIN snow_depth ON station_id = station.id
        AND day = (SELECT MAX(day) FROM snow_depth WHERE station_id = station.id)
    WHERE network = :network AND lon BETWEEN :minLon AND :maxLon AND lat BETWEEN :minLat AND :maxLat AND measured_at >= :since`;

interface LatestRow {
    code: string;
    name: string;
    lon: number;
    lat: number;
    elevation_m: number;
    provider_name: string;
    provider_url: string;
    depth_cm: number;
    measured_at: number;
    season_days: number;
}

/** Stores snow depths in whole centimetres, times in seconds since 1970. */
export class SqliteSnowDepthStore implements SnowDepthStore {
    private readonly saveStation: StatementSync;
    private readonly saveDepth: StatementSync;
    private readonly saveCollection: StatementSync;
    private readonly latest: StatementSync;
    private readonly collection: StatementSync;
    private readonly saveArchive: StatementSync;
    private readonly archive: StatementSync;
    private readonly checkArchive: StatementSync;

    constructor(private readonly database: SqliteDatabase) {
        this.saveStation = database.prepare(SAVE_STATION);
        this.saveDepth = database.prepare(SAVE_DEPTH);
        this.saveCollection = database.prepare(SAVE_COLLECTION);
        this.latest = database.prepare(FIND_LATEST);
        this.collection = database.prepare('SELECT collected_at FROM snow_depth_collection WHERE network = ?');
        this.saveArchive = database.prepare(SAVE_ARCHIVE);
        this.archive = database.prepare('SELECT imported_from, imported_at, edition, checked_at FROM snow_depth_archive WHERE network = ?');
        this.checkArchive = database.prepare('UPDATE snow_depth_archive SET checked_at = :checkedAt WHERE network = :network');
    }

    save(network: string, measurements: readonly SnowMeasurement[], collectedAt: Date): void {
        this.database.transaction(() => {
            for (const measurement of measurements) this.saveOne(network, measurement);
            this.saveCollection.run({ network, collectedAt: Math.floor(collectedAt.getTime() / 1000) });
        });
    }

    add(network: string, measurements: readonly SnowMeasurement[]): void {
        this.database.transaction(() => {
            for (const measurement of measurements) this.saveOne(network, measurement);
        });
    }

    archiveImport(network: string): (ArchiveImport & { checkedAt: Date }) | undefined {
        const row = this.archive.get(network);
        return (
            row && {
                from: new Date(`${String(row.imported_from)}T00:00:00Z`),
                importedAt: new Date(Number(row.imported_at) * 1000),
                edition: typeof row.edition === 'string' ? row.edition : undefined,
                checkedAt: new Date(Number(row.checked_at) * 1000),
            }
        );
    }

    markImported(network: string, { from, importedAt, edition }: ArchiveImport): void {
        this.saveArchive.run({
            network,
            from: from.toISOString().slice(0, 10),
            importedAt: Math.floor(importedAt.getTime() / 1000),
            edition: edition ?? null,
        });
    }

    markChecked(network: string, checkedAt: Date): void {
        this.checkArchive.run({ network, checkedAt: Math.floor(checkedAt.getTime() / 1000) });
    }

    collectedAt(network: string): Date | undefined {
        const row = this.collection.get(network);
        return row && new Date(Number(row.collected_at) * 1000);
    }

    findLatest(
        network: string,
        { minLon, minLat, maxLon, maxLat }: BoundingBox,
        since: Date,
        seasonStart: string
    ): StoredSnowMeasurement[] {
        const rows = this.latest.all({
            network,
            minLon,
            minLat,
            maxLon,
            maxLat,
            since: Math.ceil(since.getTime() / 1000),
            seasonStart,
        });
        return (rows as unknown as LatestRow[]).map((row) => ({
            stationId: row.code,
            station: row.name,
            location: { lon: row.lon, lat: row.lat },
            elevationM: row.elevation_m,
            depthCm: row.depth_cm,
            measuredAt: new Date(row.measured_at * 1000),
            seasonDays: row.season_days,
            provider: { name: row.provider_name, url: row.provider_url },
        }));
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
