import { BlobCacheSkiAreaCatalog } from '@/adapters/out/blobcache/blob-cache-ski-area-catalog';
import { BlobCacheSkiFeatureStore } from '@/adapters/out/blobcache/blob-cache-ski-feature-store';
import { OpenSkiDataGeoJsonSource } from '@/adapters/out/openskidata/open-ski-data-geojson-source';
import type { BlobCache } from '@/application/ports/blob-cache';
import type { Logger } from '@/application/ports/logger';
import { SkiAreaIndex } from '@/application/services/ski-area-index';
import { GetSkiAreaFeaturesUseCase } from '@/application/usecases/get-ski-area-features-use-case';
import { GetSkiAreaUseCase } from '@/application/usecases/get-ski-area-use-case';
import { ImportSkiDataUseCase } from '@/application/usecases/import-ski-data-use-case';
import { ListSkiAreasUseCase } from '@/application/usecases/list-ski-areas-use-case';
import { SearchSkiAreasUseCase } from '@/application/usecases/search-ski-areas-use-case';
import type { AppConfig } from '@/config/config';
import type { RegionLimits } from '@/domain/region-limits';

export interface SkiDataComponents {
    index: SkiAreaIndex;
    source: OpenSkiDataGeoJsonSource;
    importSkiData: ImportSkiDataUseCase;
    searchSkiAreas: SearchSkiAreasUseCase;
    listSkiAreas: ListSkiAreasUseCase;
    getSkiArea: GetSkiAreaUseCase;
    getSkiAreaFeatures: GetSkiAreaFeaturesUseCase;
}

/** Wires the ski-area catalog (shared by the server and the import CLI). */
export function createSkiData(config: AppConfig, cache: BlobCache, limits: RegionLimits, log: Logger): SkiDataComponents {
    const source = new OpenSkiDataGeoJsonSource(cache, { baseUrl: config.OPENSKIDATA_BASE_URL, log });
    const index = new SkiAreaIndex();
    const features = new BlobCacheSkiFeatureStore(cache);
    return {
        index,
        source,
        importSkiData: new ImportSkiDataUseCase({ source, catalog: new BlobCacheSkiAreaCatalog(cache), features, index }, limits, {
            countries: config.SKI_CATALOG_COUNTRIES,
        }),
        searchSkiAreas: new SearchSkiAreasUseCase(index),
        listSkiAreas: new ListSkiAreasUseCase(index),
        getSkiArea: new GetSkiAreaUseCase(index),
        getSkiAreaFeatures: new GetSkiAreaFeaturesUseCase({ index, store: features }, source.attribution, {
            hideCutNeighbours: config.SKI_HIDE_CUT_NEIGHBOURS,
        }),
    };
}
