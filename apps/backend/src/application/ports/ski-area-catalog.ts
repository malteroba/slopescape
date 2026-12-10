import type { SkiArea } from '@/domain/ski-area';

export interface SkiAreaCatalogSnapshot {
    /** Upstream build the catalog was derived from. */
    readonly version: string;
    readonly importedAt: Date;
    readonly areas: readonly SkiArea[];
}

/** Persistent store of the derived ski-area catalog. */
export interface SkiAreaCatalog {
    load(): Promise<SkiAreaCatalogSnapshot | undefined>;
    save(snapshot: SkiAreaCatalogSnapshot): Promise<void>;
}
