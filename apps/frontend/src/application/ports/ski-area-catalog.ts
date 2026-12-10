import type { SkiArea } from '@/domain/ski-area';

/** Searchable catalog of ski areas (backend `GET /api/v1/ski-areas`). */
export interface SkiAreaCatalog {
    /** Ranked suggestions; rejects with an `AbortError` when `signal` aborts. */
    search(query: string, limit: number, signal?: AbortSignal): Promise<SkiArea[]>;
}
