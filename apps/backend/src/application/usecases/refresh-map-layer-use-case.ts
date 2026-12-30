import type { Logger } from '@/application/ports/logger';
import type { GetMapLayerUseCase } from '@/application/usecases/get-map-layer-use-case';
import type { GetSkiAreaUseCase } from '@/application/usecases/get-ski-area-use-case';
import type { MapLayerDefinition } from '@/domain/map-layer';

/** Loads one map layer of a ski area from OSM again, whatever is cached (ADR-0058). */
export class RefreshMapLayerUseCase<Layers extends Record<string, MapLayerDefinition> = Record<string, MapLayerDefinition>> {
    constructor(
        private readonly getSkiArea: Pick<GetSkiAreaUseCase, 'execute'>,
        private readonly getMapLayer: Pick<GetMapLayerUseCase<Layers>, 'execute'>,
        private readonly log: Logger
    ) {}

    /**
     * Resolves when the layer is loaded; a failure is only logged. An unknown ski area is thrown at once.
     *
     * @throws CatalogNotReadyError before the first import.
     * @throws SkiAreaNotFoundError for unknown IDs.
     */
    execute(skiAreaId: string, layerId: keyof Layers & string): Promise<void> {
        const { name, region } = this.getSkiArea.execute(skiAreaId);
        const fields = { skiAreaId, layerId };
        this.log.info(`Refreshing the layer ${layerId} of ${name}`, fields);
        return this.getMapLayer.execute(layerId, region, { refresh: true }).then(
            ({ features }) => this.log.info(`Refreshed the layer ${layerId} of ${name}: ${features.length} features`, fields),
            (reason: unknown) => {
                const error = reason instanceof Error ? reason.message : String(reason);
                this.log.error(`The layer ${layerId} of ${name} could not be refreshed: ${error}`, { ...fields, error });
            }
        );
    }
}
