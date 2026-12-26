import type { LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { RegionData } from '@/application/services/region-data';
import type { Cliff } from '@/domain/map-data/cliff';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/style/rendering-style';

const ROCKY_KINDS = new Set(['rock', 'scree']);

/**
 * Rocks (FR-FEAT-012): boulders in bare-rock and scree areas and rock faces along cliffs, which leave rivers and lakes free. Without cliffs (their
 * request failed) the boulders are still shown.
 */
export class RockLayer implements MapLayer {
    readonly id = 'rocks';
    readonly title = 'Rocks';
    readonly objectCategory = 'rocks';

    constructor(
        private readonly style: Pick<RenderingStyle, 'rocks' | 'cliffs' | 'water' | 'smallObjects' | 'landCover'> = DEFAULT_RENDERING_STYLE
    ) {}

    load(data: RegionData): Promise<LoadedLayer> {
        const cliffs: Promise<Cliff[]> = data.cliffs().then(
            (result) => result.cliffs,
            () => []
        );
        return Promise.all([data.landCover(), cliffs]).then(([landCover, lines]) => ({
            attribution: landCover.attribution,
            build: {
                kind: 'rocks',
                landCover: landCover.features.filter((feature) => feature.type === 'area' && ROCKY_KINDS.has(feature.kind)),
                cliffs: lines,
                water: landCover.features.filter((feature) => feature.kind === 'water' || feature.kind === 'river'),
                style: {
                    rocks: this.style.rocks,
                    cliffs: this.style.cliffs,
                    water: this.style.water,
                    smallObjects: this.style.smallObjects,
                    landCover: this.style.landCover,
                },
            },
        }));
    }
}
