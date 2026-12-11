import type { CliffRepository } from '@/application/ports/cliff-repository';
import type { LandCoverRepository } from '@/application/ports/land-cover-repository';
import type { LoadedLayer, MapLayer, RegionRequest } from '@/application/ports/map-layer';
import { buildBoulders } from '@/domain/boulders';
import type { Cliff } from '@/domain/cliff';
import { buildCliffFaces } from '@/domain/cliff-faces';
import { layerGeometry } from '@/domain/layer-geometry';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/rendering-style';

/**
 * Rocks (FR-FEAT-012): boulders in bare-rock and scree areas and rock faces along cliffs. Without cliffs (their
 * request failed) the boulders are still shown.
 */
export class RockLayer implements MapLayer {
    readonly id = 'rocks';
    readonly title = 'Rocks';

    constructor(
        private readonly landCover: LandCoverRepository,
        private readonly cliffs: CliffRepository,
        private readonly style: Pick<RenderingStyle, 'rocks' | 'cliffs'> = DEFAULT_RENDERING_STYLE
    ) {}

    load({ bbox }: RegionRequest): Promise<LoadedLayer> {
        const cliffs: Promise<Cliff[]> = this.cliffs.load(bbox).then(
            (result) => result.cliffs,
            () => []
        );
        return Promise.all([this.landCover.load(bbox), cliffs]).then(([landCover, lines]) => ({
            attribution: landCover.attribution,
            build: (model) =>
                layerGeometry({
                    solids: [buildBoulders(landCover.features, model, this.style.rocks), buildCliffFaces(lines, model, this.style.cliffs)],
                }),
        }));
    }
}
