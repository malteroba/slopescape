import { type ProblemDto, decodeTerrain } from '@skimap/contracts';
import type { TerrainRepository } from '@/application/ports/terrain-repository';
import type { BBox, Terrain } from '@/domain/geo';

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export class HttpTerrainRepository implements TerrainRepository {
    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    async load(bbox: BBox, maxSize?: number): Promise<Terrain> {
        const params = new URLSearchParams({ bbox: [bbox.minLon, bbox.minLat, bbox.maxLon, bbox.maxLat].join(',') });
        if (maxSize !== undefined) {
            params.set('maxSize', String(maxSize));
        }
        const response = await this.fetchFn(`${this.baseUrl}/api/v1/terrain?${params.toString()}`);
        if (!response.ok) {
            throw new Error(await problemMessage(response));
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

async function problemMessage(response: Response): Promise<string> {
    try {
        const problem = (await response.json()) as ProblemDto;
        return problem.detail ?? problem.title;
    } catch {
        return `Terrain request failed with HTTP ${response.status}`;
    }
}
