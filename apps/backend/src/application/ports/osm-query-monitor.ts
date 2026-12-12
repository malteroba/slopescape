/** Snapshot of the OSM query queue; times in epoch milliseconds. */
export interface OsmQueryStatus {
    queued: number;
    running: { startedAt: number; endpoint: string | undefined } | undefined;
    pausedEndpoints: readonly { endpoint: string; until: number; reason: string }[];
    completed: number;
    failed: number;
}

/** Reports the state of the queries an `OsmElementSource` runs. */
export interface OsmQueryMonitor {
    status(): OsmQueryStatus;
}
