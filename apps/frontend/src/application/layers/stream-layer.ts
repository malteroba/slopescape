import type { LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { RegionData } from '@/application/services/region-data';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/style/rendering-style';

/**
 * Streams as thin lines on the terrain (FR-FEAT-009, ADR-0025): many small features with a small visual effect, so
 * they are cheap lines, built late, after the water areas and rivers of the `WaterLayer`.
 */
export class StreamLayer implements MapLayer {
    readonly id = 'streams';
    readonly title = 'Streams';
    readonly objectCategory = 'water';

    constructor(private readonly style: Pick<RenderingStyle, 'streams'> = DEFAULT_RENDERING_STYLE) {}

    load(data: RegionData): Promise<LoadedLayer> {
        return data.landCover().then((landCover) => ({
            attribution: landCover.attribution,
            build: {
                kind: 'streams',
                // the water areas cut the streams running through them
                landCover: landCover.features.filter((feature) => feature.kind === 'stream' || feature.kind === 'water'),
                style: { streams: this.style.streams },
            },
        }));
    }
}
