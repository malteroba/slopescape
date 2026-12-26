import type { LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { RegionData } from '@/application/services/region-data';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/style/rendering-style';

type RockLayerStyle = Pick<
    RenderingStyle,
    'rocks' | 'cliffs' | 'forest' | 'runs' | 'buildings' | 'roads' | 'water' | 'smallObjects' | 'landCover'
>;

const ROCKY_KINDS = new Set(['rock', 'scree']);

/**
 * Rocks (FR-FEAT-012): boulders in bare-rock and scree areas and rock faces along cliffs, which leave runs,
 * buildings, roads, rivers and lakes free. Without cliffs (their request failed) the boulders are still shown.
 */
export class RockLayer implements MapLayer {
    readonly id = 'rocks';
    readonly title = 'Rocks';
    readonly objectCategory = 'rocks';

    constructor(private readonly style: RockLayerStyle = DEFAULT_RENDERING_STYLE) {}

    load(data: RegionData): Promise<LoadedLayer> {
        return Promise.all([data.landCover(), data.cliffsIfLoaded(), data.forestClearings()]).then(([landCover, cliffs, clearings]) => ({
            attribution: landCover.attribution,
            build: {
                kind: 'rocks',
                landCover: landCover.features.filter((feature) => feature.type === 'area' && ROCKY_KINDS.has(feature.kind)),
                cliffs,
                // lifts pass over cliffs
                clearings: { ...clearings, skiFeatures: clearings.skiFeatures.filter(({ kind }) => kind !== 'lift') },
                style: {
                    rocks: this.style.rocks,
                    cliffs: this.style.cliffs,
                    forest: this.style.forest,
                    runs: this.style.runs,
                    buildings: this.style.buildings,
                    roads: this.style.roads,
                    water: this.style.water,
                    smallObjects: this.style.smallObjects,
                    landCover: this.style.landCover,
                },
            },
        }));
    }
}
