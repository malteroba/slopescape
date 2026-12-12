/** `GET /api/v1/status`: state of background work, for monitoring. */
export interface StatusDto {
    osm: OsmQueryStatusDto;
}

/** OSM (Overpass) queries since the server started. Endpoints are given by host only. */
export interface OsmQueryStatusDto {
    /** Queries waiting for their turn (one runs at a time). */
    queued: number;
    /** The query being run, or null. `endpoint` is null while it waits for an endpoint. */
    running: { startedAt: string; endpoint: string | null } | null;
    /** Endpoints that are not asked until `until` (after a 429 or without a free slot). */
    pausedEndpoints: { endpoint: string; until: string; reason: string }[];
    completed: number;
    failed: number;
}
