import type { SkiFeatureCollectionDto, SkiLineGeometryDto } from '@slopescape/contracts';
import { type FetchFn, LastRequestCache, problemMessage } from '@/adapters/out/http/http-support';
import type { SkiFeatureRepository } from '@/application/ports/ski-feature-repository';
import type { SkiAreaFeatures, SkiFeature, SkiLine } from '@/domain/ski-feature';

/** Keeps the last ski area, so that the ski-feature and forest layers share one request. */
export class HttpSkiFeatureRepository implements SkiFeatureRepository {
    private readonly cache = new LastRequestCache<SkiAreaFeatures>();

    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    load(skiAreaId: string): Promise<SkiAreaFeatures> {
        return this.cache.get(skiAreaId, () => this.fetch(skiAreaId));
    }

    private async fetch(skiAreaId: string): Promise<SkiAreaFeatures> {
        const response = await this.fetchFn(`${this.baseUrl}/api/v1/ski-areas/${encodeURIComponent(skiAreaId)}/features`);
        if (!response.ok) {
            throw new Error(await problemMessage(response, 'Lifts and runs'));
        }
        const collection = (await response.json()) as SkiFeatureCollectionDto;
        return {
            attribution: collection.attribution,
            features: collection.features.map(({ properties, geometry }): SkiFeature => {
                const lines = toLines(geometry);
                const name = properties.name !== undefined ? { name: properties.name } : {};
                const ref = properties.ref !== undefined ? { ref: properties.ref } : {};
                if (properties.kind === 'lift') {
                    return {
                        kind: 'lift',
                        ...name,
                        ...ref,
                        ...(properties.liftType !== undefined && { liftType: properties.liftType }),
                        lines,
                    };
                }
                return {
                    kind: 'run',
                    ...name,
                    ...ref,
                    uses: [...properties.uses],
                    ...(properties.difficulty !== undefined && { difficulty: properties.difficulty }),
                    isArea: properties.isArea,
                    lines,
                };
            }),
        };
    }
}

function toLines(geometry: SkiLineGeometryDto): SkiLine[] {
    const lines = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates;
    return lines.map((line) => line.map(([lon, lat]) => ({ lon, lat })));
}
