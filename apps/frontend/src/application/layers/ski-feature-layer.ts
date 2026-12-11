import type { LoadedLayer, MapLayer, RegionRequest } from '@/application/ports/map-layer';
import type { SkiFeatureRepository } from '@/application/ports/ski-feature-repository';
import { buildLifts } from '@/domain/feature-layers';
import { layerGeometry } from '@/domain/layer-geometry';
import { buildPistes } from '@/domain/piste-surfaces';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/rendering-style';

/** Lifts and runs of a ski area (FR-FEAT-002, FR-FEAT-003); regions without a ski area have none. */
export class SkiFeatureLayer implements MapLayer {
    readonly id = 'ski-features';
    readonly title = 'Lifts and runs';

    constructor(
        private readonly repository: SkiFeatureRepository,
        private readonly style: Pick<RenderingStyle, 'pistes' | 'lifts'> = DEFAULT_RENDERING_STYLE
    ) {}

    load({ skiAreaId }: RegionRequest): Promise<LoadedLayer> | undefined {
        if (skiAreaId === undefined) return undefined;
        return this.repository.load(skiAreaId).then(({ features, attribution }) => ({
            attribution,
            build: (model) => {
                const pistes = buildPistes(features, model, this.style.pistes);
                const lifts = buildLifts(features, model, this.style.lifts);
                return layerGeometry({
                    lines: [pistes.outlines, pistes.centerLines, lifts.lines],
                    surfaces: pistes.surfaces,
                    solids: [lifts.pylons],
                });
            },
        }));
    }
}
