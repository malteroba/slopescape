import { describe, expect, it } from 'vitest';
import type { OsmQueryStatus } from '@/application/ports/osm-query-monitor';
import { GetStatusUseCase } from '@/application/usecases/get-status-use-case';

describe('GetStatusUseCase', () => {
    it('reports the state of the OSM queries', () => {
        const osm: OsmQueryStatus = { queued: 3, running: undefined, pausedEndpoints: [], completed: 1, failed: 0 };

        expect(new GetStatusUseCase({ status: () => osm }).execute()).toEqual({ osm });
    });
});
