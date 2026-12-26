import type { LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { RegionData } from '@/application/services/region-data';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/style/rendering-style';

/**
 * Lifts of a ski area as cables and pylons (FR-FEAT-002); regions without a ski area have none. A layer of its own,
 * apart from the runs: lifts build in milliseconds and show right after the terrain.
 */
export class LiftLayer implements MapLayer {
    readonly id = 'lifts';
    readonly title = 'Lifts';
    readonly urgent = true;

    constructor(private readonly style: Pick<RenderingStyle, 'lifts' | 'smallObjects'> = DEFAULT_RENDERING_STYLE) {}

    load(data: RegionData): Promise<LoadedLayer> | undefined {
        return data.skiFeatures()?.then(({ features, attribution }) => ({
            attribution,
            build: {
                kind: 'lifts',
                features: features.filter((feature) => feature.kind === 'lift'),
                style: { lifts: this.style.lifts, smallObjects: this.style.smallObjects },
            },
        }));
    }
}
