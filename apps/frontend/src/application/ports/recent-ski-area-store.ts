import type { SkiArea } from '@/domain/ski-area';

/** The ski areas shown last, most recent first, kept across reloads (FR-SEARCH-009, FR-SEARCH-011). */
export interface RecentSkiAreaStore {
    load(): SkiArea[];
    /** Puts the ski area first; drops the oldest beyond the limit. */
    add(area: SkiArea): void;
    /** E.g. a ski area that no longer exists. */
    remove(id: string): void;
}
