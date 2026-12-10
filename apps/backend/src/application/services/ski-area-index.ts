import type { SkiAreaCatalogSnapshot } from '@/application/ports/ski-area-catalog';
import { CatalogNotReadyError } from '@/domain/errors';
import type { SkiArea } from '@/domain/ski-area';
import { type SearchableSkiArea, toSearchable } from '@/domain/ski-area-search';

export interface IndexedCatalog {
    readonly version: string;
    readonly entries: readonly SearchableSkiArea[];
    readonly byId: ReadonlyMap<string, SkiArea>;
}

/** In-memory search index of the current catalog; replaced atomically after an import. */
export class SkiAreaIndex {
    private catalog: IndexedCatalog | undefined;

    get version(): string | undefined {
        return this.catalog?.version;
    }

    replace(snapshot: SkiAreaCatalogSnapshot): void {
        this.catalog = {
            version: snapshot.version,
            entries: snapshot.areas.map(toSearchable),
            byId: new Map(snapshot.areas.map((area) => [area.id, area])),
        };
    }

    /** @throws CatalogNotReadyError before the first import. */
    current(): IndexedCatalog {
        if (!this.catalog) throw new CatalogNotReadyError();
        return this.catalog;
    }
}
