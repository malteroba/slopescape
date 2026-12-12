import type { OsmQueryMonitor, OsmQueryStatus } from '@/application/ports/osm-query-monitor';

export interface Status {
    osm: OsmQueryStatus;
}

/** State of background work (queued OSM queries, paused endpoints) for monitoring. */
export class GetStatusUseCase {
    constructor(private readonly osm: OsmQueryMonitor) {}

    execute(): Status {
        return { osm: this.osm.status() };
    }
}
