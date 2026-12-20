import type { SkiFeatureCollectionDto, SkiLineGeometryDto } from '@slopescape/contracts';
import { type FetchFn, problemMessage } from '@/adapters/out/http/http-support';
import type { SkiFeatureRepository } from '@/application/ports/ski-feature-repository';
import type { SkiAreaFeatures, SkiFeature, SkiLine } from '@/domain/ski-feature';

export class HttpSkiFeatureRepository implements SkiFeatureRepository {
    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    load(skiAreaId: string): Promise<SkiAreaFeatures> {
        return this.fetch(skiAreaId);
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
                const neighbour = properties.neighbour === true ? { neighbour: true as const } : {};
                if (properties.kind === 'lift') {
                    return {
                        kind: 'lift',
                        ...name,
                        ...ref,
                        ...(properties.liftType !== undefined && { liftType: properties.liftType }),
                        ...neighbour,
                        ...(properties.tunnel === true && { tunnel: true as const }),
                        ...defined({
                            capacity: properties.capacity,
                            occupancy: properties.occupancy,
                            durationS: properties.durationS,
                            heating: properties.heating,
                            bubble: properties.bubble,
                            detachable: properties.detachable,
                        }),
                        lines,
                    };
                }
                return {
                    kind: 'run',
                    ...name,
                    ...ref,
                    uses: [...properties.uses],
                    ...(properties.difficulty !== undefined && { difficulty: properties.difficulty }),
                    ...neighbour,
                    ...(properties.tunnel === true && { tunnel: true as const }),
                    ...defined({ grooming: properties.grooming, lit: properties.lit }),
                    isArea: properties.isArea,
                    lines,
                };
            }),
        };
    }
}

/** The entries that are not undefined (optional properties must be left out, not set to undefined). */
function defined<T extends object>(values: { [K in keyof T]: T[K] | undefined }): Partial<T> {
    return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)) as Partial<T>;
}

function toLines(geometry: SkiLineGeometryDto): SkiLine[] {
    const lines = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates;
    return lines.map((line) => line.map(([lon, lat]) => ({ lon, lat })));
}
