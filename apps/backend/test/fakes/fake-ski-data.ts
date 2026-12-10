import type { SkiAreaCatalog, SkiAreaCatalogSnapshot } from '@/application/ports/ski-area-catalog';
import type { SkiDataBuild, SkiDataSource, UpstreamSkiArea, UpstreamSkiFeature } from '@/application/ports/ski-data-source';

async function* stream<T>(items: readonly T[]): AsyncIterable<T> {
    for (const item of items) yield await Promise.resolve(item);
}

export class FakeSkiDataSource implements SkiDataSource {
    readonly attribution = 'Fake ski data';
    version = 'build-1';
    skiAreaList: UpstreamSkiArea[] = [];
    liftList: UpstreamSkiFeature[] = [];
    runList: UpstreamSkiFeature[] = [];
    fail = false;

    async latestBuild(): Promise<SkiDataBuild> {
        return Promise.resolve({ version: this.version });
    }

    skiAreas(): AsyncIterable<UpstreamSkiArea> {
        if (this.fail) throw new Error('upstream down');
        return stream(this.skiAreaList);
    }

    lifts(): AsyncIterable<UpstreamSkiFeature> {
        return stream(this.liftList);
    }

    runs(): AsyncIterable<UpstreamSkiFeature> {
        return stream(this.runList);
    }
}

export class FakeSkiAreaCatalog implements SkiAreaCatalog {
    stored: SkiAreaCatalogSnapshot | undefined;
    saves = 0;

    async load(): Promise<SkiAreaCatalogSnapshot | undefined> {
        return Promise.resolve(this.stored);
    }

    async save(snapshot: SkiAreaCatalogSnapshot): Promise<void> {
        this.saves++;
        this.stored = snapshot;
        return Promise.resolve();
    }
}

export function upstreamArea(overrides: Partial<UpstreamSkiArea> & Pick<UpstreamSkiArea, 'upstreamId'>): UpstreamSkiArea {
    return {
        name: 'Damüls',
        status: 'operating',
        activities: ['downhill'],
        places: [{ countryCode: 'AT', countryName: 'Austria', region: 'Vorarlberg' }],
        sources: [{ type: 'openstreetmap', id: `relation/${overrides.upstreamId.length}` }],
        geometryExtent: { minLon: 9.88, minLat: 47.28, maxLon: 9.88, maxLat: 47.28 },
        ...overrides,
    };
}

export function lift(skiAreaId: string, points: [number, number][], status = 'operating'): UpstreamSkiFeature {
    return { status, skiAreaIds: [skiAreaId], points: points.map(([lon, lat]) => ({ lon, lat })) };
}
