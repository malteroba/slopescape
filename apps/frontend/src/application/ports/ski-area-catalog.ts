import type { SkiArea } from '@/domain/ski-areas/ski-area';
import type { SkiAreaOverview } from '@/domain/ski-areas/ski-area-list';

/** Searchable catalog of ski areas (backend `GET /api/v1/ski-areas`). */
export interface SkiAreaCatalog {
    /** Ranked suggestions; rejects with an `AbortError` when `signal` aborts. */
    search(query: string, limit: number, signal?: AbortSignal): Promise<SkiArea[]>;
    /** Ski area by stable ID; rejects with a user-facing message if it is unknown. */
    get(id: string): Promise<SkiArea>;
    /** All downhill ski areas; rejects with a user-facing message. */
    list(): Promise<SkiAreaOverview[]>;
}

/** The catalog has no ski area with this ID (any more), unlike a failed request. */
export class SkiAreaNotFoundError extends Error {
    constructor(id: string) {
        super(`Ski area "${id}" not found.`);
        this.name = 'SkiAreaNotFoundError';
    }
}
