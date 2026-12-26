import { TERRAIN_FORMAT_VERSION, decodeTerrain } from '@slopescape/contracts';
import { type FetchFn, bboxParam, problemMessage } from '@/adapters/out/http/http-support';
import type { TerrainRepository } from '@/application/ports/terrain-repository';
import type { BBox, Terrain } from '@/domain/shared/geo';

export class HttpTerrainRepository implements TerrainRepository {
    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    async load(bbox: BBox, maxSize?: number): Promise<Terrain> {
        // the format in the URL keeps responses in an older one, still in the browser's cache after an update, from being used
        const params = new URLSearchParams({ bbox: bboxParam(bbox), format: String(TERRAIN_FORMAT_VERSION) });
        if (maxSize !== undefined) {
            params.set('maxSize', String(maxSize));
        }
        const response = await this.fetchFn(`${this.baseUrl}/api/v1/terrain?${params.toString()}`);
        if (!response.ok) {
            throw new Error(await problemMessage(response, 'Terrain'));
        }
        const { header, values } = decodeTerrain(await response.arrayBuffer());
        return {
            grid: {
                bbox: header.bbox,
                width: header.width,
                height: header.height,
                values,
                minElevation: header.minElevation,
                maxElevation: header.maxElevation,
            },
            source: header.source,
            attribution: header.attribution,
        };
    }
}
