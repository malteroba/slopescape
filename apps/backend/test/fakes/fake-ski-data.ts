import type { SkiAreaCatalog, SkiAreaCatalogSnapshot } from '@/application/ports/ski-area-catalog';
import type { SkiDataBuild, SkiDataSource, UpstreamLift, UpstreamRun, UpstreamSkiArea } from '@/application/ports/ski-data-source';
import type { SkiFeatureStore } from '@/application/ports/ski-feature-store';
import type { SkiAreaFeatures } from '@/domain/ski-feature';

async function* stream<T>(items: readonly T[]): AsyncIterable<T> {
    for (const item of items) yield await Promise.resolve(item);
}

export class FakeSkiDataSource implements SkiDataSource {
    readonly attribution = 'Fake ski data';
    version = 'build-1';
    skiAreaList: UpstreamSkiArea[] = [];
    liftList: UpstreamLift[] = [];
    runList: UpstreamRun[] = [];
    fail = false;

    async latestBuild(): Promise<SkiDataBuild> {
        return Promise.resolve({ version: this.version });
    }

    skiAreas(): AsyncIterable<UpstreamSkiArea> {
        if (this.fail) throw new Error('upstream down');
        return stream(this.skiAreaList);
    }

    lifts(): AsyncIterable<UpstreamLift> {
        return stream(this.liftList);
    }

    runs(): AsyncIterable<UpstreamRun> {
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

const toLine = (points: [number, number][]): { lon: number; lat: number }[] => points.map(([lon, lat]) => ({ lon, lat }));

export function lift(skiAreaId: string, points: [number, number][], status = 'operating'): UpstreamLift {
    return { status, skiAreaIds: [skiAreaId], liftType: 'chair_lift', lines: [toLine(points)], isArea: false };
}

export function run(skiAreaId: string, points: [number, number][], status = 'operating'): UpstreamRun {
    return { status, skiAreaIds: [skiAreaId], uses: ['downhill'], difficulty: 'easy', lines: [toLine(points)], isArea: false };
}

export class FakeSkiFeatureStore implements SkiFeatureStore {
    readonly stored = new Map<string, SkiAreaFeatures>();

    async save(skiAreaId: string, features: SkiAreaFeatures): Promise<void> {
        this.stored.set(skiAreaId, features);
        return Promise.resolve();
    }

    async load(skiAreaId: string): Promise<SkiAreaFeatures | undefined> {
        return Promise.resolve(this.stored.get(skiAreaId));
    }
}
