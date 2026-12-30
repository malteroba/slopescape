import { describe, expect, it } from 'vitest';
import type { UpstreamRun, UpstreamSkiArea } from '@/application/ports/ski-data-source';
import { SkiAreaIndex } from '@/application/services/ski-area-index';
import { ImportSkiDataUseCase, catalogVersion } from '@/application/usecases/import-ski-data-use-case';
import { RegionLimits } from '@/domain/region-limits';
import { FakeSkiAreaCatalog, FakeSkiDataSource, FakeSkiFeatureStore, lift, run, upstreamArea } from '~/fakes/fake-ski-data';
import { skiArea } from '~/fakes/ski-area-fixtures';

interface Setup {
    source: FakeSkiDataSource;
    catalog: FakeSkiAreaCatalog;
    features: FakeSkiFeatureStore;
    index: SkiAreaIndex;
    useCase: ImportSkiDataUseCase;
}

const setup = (countries: readonly string[] = ['AT', 'CH']): Setup => {
    const source = new FakeSkiDataSource();
    const catalog = new FakeSkiAreaCatalog();
    const features = new FakeSkiFeatureStore();
    const index = new SkiAreaIndex();
    const useCase = new ImportSkiDataUseCase({ source, catalog, features, index }, new RegionLimits(), {
        countries,
        now: () => new Date('2026-01-01T00:00:00Z'),
    });
    return { source, catalog, features, index, useCase };
};

describe('ImportSkiDataUseCase', () => {
    it('imports ski areas with regions derived from lifts and runs', async () => {
        const { source, catalog, index, useCase } = setup();
        const statistics = { runLengthKm: { easy: 12.5 }, minElevationM: 1430, maxElevationM: 2050 };
        source.skiAreaList = [upstreamArea({ upstreamId: 'a', sources: [{ type: 'openstreetmap', id: 'relation/6940815' }], statistics })];
        source.liftList = [
            lift('a', [
                [9.87, 47.27],
                [9.89, 47.29],
            ]),
            lift(
                'a',
                [
                    [9.95, 47.3],
                    [9.96, 47.31],
                ],
                'abandoned'
            ),
        ];
        source.runList = [
            run('a', [
                [9.86, 47.26],
                [9.87, 47.27],
            ]),
        ];

        const result = await useCase.execute();

        expect(result).toEqual({
            status: 'imported',
            version: catalogVersion({ version: 'build-1' }),
            skiAreas: 1,
            skippedWithoutId: 0,
            duplicateIds: 0,
        });
        const area = index.current().byId.get('osm-relation-6940815')!;
        expect(area).toMatchObject({
            name: 'Damüls',
            countryCode: 'AT',
            regionName: 'Vorarlberg',
            liftCount: 1,
            isExcerpt: false,
            statistics,
        });
        expect(area.anchor.lon).toBeCloseTo(9.88, 9);
        expect(area.anchor.lat).toBeCloseTo(47.28, 9);
        expect(area.region.minLon).toBeLessThan(9.86);
        expect(area.region.maxLon).toBeLessThan(9.95);
        expect(catalog.stored?.areas).toHaveLength(1);
    });

    it.each([
        { uses: ['nordic'], isExcerpt: false },
        { uses: ['downhill'], isExcerpt: true },
    ])('is an excerpt only if lifts or downhill runs are cut off: $uses (FR-SEARCH-005)', async ({ uses, isExcerpt }) => {
        const { source, index, useCase } = setup();
        source.skiAreaList = [upstreamArea({ upstreamId: 'a', sources: [{ type: 'openstreetmap', id: 'way/1' }] })];
        source.liftList = [
            lift('a', [
                [9.87, 47.27],
                [9.89, 47.29],
            ]),
        ];
        const farRun = run('a', [
            [9.5, 47],
            [10.2, 47.5],
        ]);
        source.runList = [{ ...farRun, uses }];

        await useCase.execute();

        const area = index.current().byId.get('osm-way-1')!;
        expect(area.isExcerpt).toBe(isExcerpt);
        expect(area.region.areaKm2()).toBeLessThan(20);
    });

    it('knows the height above which 70 % of the runs lie, without freeride and closed ones and areas (ADR-0054)', async () => {
        const { source, index, useCase } = setup();
        source.skiAreaList = [upstreamArea({ upstreamId: 'a', sources: [{ type: 'openstreetmap', id: 'relation/1' }] })];
        const fromTo = (bottomM: number, topM: number): Pick<UpstreamRun, 'lines'> => ({
            lines: [
                [
                    { lon: 9.86, lat: 47.26, elevationM: topM },
                    { lon: 9.87, lat: 47.27, elevationM: bottomM },
                ],
            ],
        });
        source.runList = [
            { ...run('a', []), ...fromTo(1000, 2000) },
            { ...run('a', []), ...fromTo(2000, 3000), difficulty: 'freeride' },
            { ...run('a', []), ...fromTo(2000, 3000), uses: ['nordic'] },
            { ...run('a', []), ...fromTo(2000, 3000), isArea: true },
            { ...run('a', [], 'abandoned'), ...fromTo(2000, 3000) },
        ];

        await useCase.execute();

        expect(index.current().byId.get('osm-relation-1')!.runElevationM! / 100).toBeCloseTo(13, 0);
    });

    it('stores the operating lifts and runs per ski area', async () => {
        const { source, features, useCase } = setup();
        source.skiAreaList = [upstreamArea({ upstreamId: 'a', sources: [{ type: 'openstreetmap', id: 'relation/1' }] })];
        source.liftList = [
            lift('a', [
                [9.87, 47.27],
                [9.890_000_4, 47.29],
            ]),
            lift(
                'a',
                [
                    [9.9, 47.3],
                    [9.91, 47.31],
                ],
                'abandoned'
            ),
            lift('other', [
                [11.9, 47.3],
                [11.91, 47.31],
            ]),
        ];
        source.liftList[0] = { ...source.liftList[0]!, tunnel: true, details: { capacity: 2400, durationS: 270 } };
        source.runList = [
            {
                ...run('a', [
                    [9.86, 47.26],
                    [9.87, 47.27],
                ]),
                tunnel: true,
                details: { grooming: 'classic' },
            },
        ];

        await useCase.execute();

        const stored = features.stored.get('osm-relation-1')!;
        expect(stored.lifts).toHaveLength(1);
        expect(stored.lifts[0]).toMatchObject({ liftType: 'chair_lift', tunnel: true, details: { capacity: 2400, durationS: 270 } });
        expect([...stored.lifts[0]!.lines[0]!]).toEqual([9_870_000, 47_270_000, 9_890_000, 47_290_000]);
        expect(stored.runs).toHaveLength(1);
        expect(stored.runs[0]).toMatchObject({
            uses: ['downhill'],
            difficulty: 'easy',
            tunnel: true,
            details: { grooming: 'classic' },
            isArea: false,
        });
    });

    it('counts a funicular or railway mapped in several pieces once (FR-SEARCH-013)', async () => {
        const { source, index, useCase } = setup();
        source.skiAreaList = [upstreamArea({ upstreamId: 'a', sources: [{ type: 'openstreetmap', id: 'relation/1' }] })];
        const piece = lift('a', [
            [9.87, 47.27],
            [9.89, 47.29],
        ]);
        source.liftList = [
            { ...piece, liftType: 'funicular', name: 'Standseilbahn' },
            { ...piece, liftType: 'funicular', name: 'Standseilbahn' },
            { ...piece, liftType: 'railway', ref: '311' },
            { ...piece, name: 'Uga' },
            { ...piece, name: 'Uga' },
        ];

        await useCase.execute();

        expect(index.current().byId.get('osm-relation-1')!.liftCount).toBe(4);
    });

    it('keeps a known run convention (FR-FEAT-003)', async () => {
        const { source, catalog, useCase } = setup();
        source.skiAreaList = ['north_america', 'mars', undefined].map((runConvention, i) =>
            upstreamArea({
                upstreamId: `area-${i}`,
                sources: [{ type: 'openstreetmap', id: `relation/${i + 1}` }],
                ...(runConvention && { runConvention }),
            })
        );

        await useCase.execute();

        expect(catalog.stored!.areas.map((area) => area.runConvention)).toEqual(['north_america', undefined, undefined]);
    });

    it('keeps the website (FR-SEARCH-013)', async () => {
        const { source, catalog, useCase } = setup();
        source.skiAreaList = [
            upstreamArea({
                upstreamId: 'a',
                sources: [{ type: 'openstreetmap', id: 'relation/1' }],
                website: 'https://damuels.at/',
            }),
            upstreamArea({ upstreamId: 'b', name: 'Other', sources: [{ type: 'openstreetmap', id: 'relation/2' }] }),
        ];

        await useCase.execute();

        const [area, other] = catalog.stored!.areas;
        expect(area).toMatchObject({ website: 'https://damuels.at/' });
        expect(other).not.toHaveProperty('website');
    });

    it('also stores lifts and runs of other or no ski areas that touch the region', async () => {
        const { source, features, index, useCase } = setup();
        source.skiAreaList = [
            upstreamArea({ upstreamId: 'a', sources: [{ type: 'openstreetmap', id: 'relation/1' }] }),
            upstreamArea({ upstreamId: 'b', name: 'Neighbour', sources: [{ type: 'openstreetmap', id: 'relation/2' }] }),
        ];
        source.liftList = [
            lift('a', [
                [9.87, 47.27],
                [9.89, 47.29],
            ]),
            lift('b', [
                [9.89, 47.29],
                [9.95, 47.3],
            ]),
        ];
        source.runList = [
            run('unknown-area', [
                [9.88, 47.28],
                [9.885, 47.275],
            ]),
        ];

        await useCase.execute();

        const stored = features.stored.get('osm-relation-1')!;
        expect(stored.lifts).toHaveLength(2);
        expect(stored.runs).toHaveLength(1);
        expect(index.current().byId.get('osm-relation-1')!.liftCount).toBe(1);
    });

    it('grows the region by a connected ski area and marks other neighbours cut by it (ADR-0035)', async () => {
        const { source, features, index, useCase } = setup();
        const area = (upstreamId: string, id: number): UpstreamSkiArea =>
            upstreamArea({ upstreamId, name: upstreamId, sources: [{ type: 'openstreetmap', id: `relation/${id}` }] });
        const downhill = (areaId: string, from: [number, number, number], to: [number, number, number]): UpstreamRun => ({
            ...run(areaId, []),
            name: areaId,
            lines: [[from, to].map(([lon, lat, elevationM]) => ({ lon, lat, elevationM }))],
        });
        source.skiAreaList = [area('own', 1), area('connected', 2), area('behind the ridge', 3)];
        source.runList = [
            downhill('own', [9.88, 47.28, 2000], [9.88, 47.3, 1500]),
            downhill('connected', [9.88, 47.3005, 1500], [9.88, 47.34, 1000]),
            downhill('behind the ridge', [9.89, 47.28, 2800], [9.95, 47.28, 2000]),
        ];

        await useCase.execute();

        const region = index.current().byId.get('osm-relation-1')!.region;
        expect(region.maxLat).toBeGreaterThan(47.34);
        expect(region.maxLon).toBeLessThan(9.95);
        expect(features.stored.get('osm-relation-1')!.runs.map(({ name, neighbour }) => [name, neighbour])).toEqual([
            ['own', undefined],
            ['connected', 'shown'],
            ['behind the ridge', 'cut'],
        ]);
    });

    it('filters by name, status and country and counts missing IDs', async () => {
        const { source, index, useCase } = setup();
        source.skiAreaList = [
            upstreamArea({ upstreamId: 'ok' }),
            upstreamArea({ upstreamId: 'unnamed', name: ' ' }),
            upstreamArea({ upstreamId: 'closed', status: 'abandoned' }),
            upstreamArea({ upstreamId: 'french', places: [{ countryCode: 'FR', countryName: 'France' }] }),
            upstreamArea({ upstreamId: 'noid', sources: [{ type: 'openstreetmap', id: 'node/42' }] }),
        ];

        const result = await useCase.execute();

        expect(result).toMatchObject({ skiAreas: 1, skippedWithoutId: 1 });
        expect(index.current().entries).toHaveLength(1);
    });

    it('keeps the ski areas of all countries without a country list (FR-SEARCH-002)', async () => {
        const { source, index, useCase } = setup([]);
        source.skiAreaList = [
            upstreamArea({ upstreamId: 'a', sources: [{ type: 'openstreetmap', id: 'relation/1' }] }),
            upstreamArea({
                upstreamId: 'b',
                sources: [{ type: 'openstreetmap', id: 'relation/2' }],
                places: [{ countryCode: 'NZ', countryName: 'New Zealand' }],
                geometryExtent: { minLon: 168.8, minLat: -45.05, maxLon: 168.82, maxLat: -45.03 },
            }),
        ];

        await useCase.execute();

        expect([...index.current().byId.values()].map((area) => area.countryCode)).toEqual(['AT', 'NZ']);
    });

    it('leaves out indoor ski halls, also under a new ID (FR-SEARCH-024)', async () => {
        const { source, index, useCase } = setup();
        source.skiAreaList = [
            upstreamArea({ upstreamId: 'a', sources: [{ type: 'openstreetmap', id: 'relation/1' }] }),
            upstreamArea({ upstreamId: 'landgraaf', sources: [{ type: 'openstreetmap', id: 'way/283482300' }] }),
            upstreamArea({
                upstreamId: 'terneuzen',
                sources: [
                    { type: 'openstreetmap', id: 'way/2' },
                    { type: 'skimap.org', id: '18177' },
                ],
            }),
        ];

        await useCase.execute();

        expect([...index.current().byId.keys()]).toEqual(['osm-relation-1']);
    });

    it('keeps the further places of a ski area across a border (FR-SEARCH-015)', async () => {
        const { source, index, useCase } = setup(['AT']);
        source.skiAreaList = [
            upstreamArea({
                upstreamId: 'a',
                places: [
                    { countryCode: 'CH', countryName: 'Switzerland', region: 'Graubunden' },
                    { countryCode: 'AT', countryName: 'Austria', region: 'Tyrol', locality: 'Ischgl' },
                ],
            }),
        ];

        await useCase.execute();

        // the main place is one of the imported countries
        expect([...index.current().byId.values()][0]).toMatchObject({
            countryCode: 'AT',
            regionName: 'Tyrol',
            locality: 'Ischgl',
            otherPlaces: [{ countryCode: 'CH', countryName: 'Switzerland', regionName: 'Graubunden' }],
        });
    });

    it('falls back to the viewport hint or a box around the point', async () => {
        const { source, index, useCase } = setup();
        source.skiAreaList = [
            upstreamArea({
                upstreamId: 'hint',
                sources: [{ type: 'openstreetmap', id: 'relation/1' }],
                viewportHint: { center: { lon: 10, lat: 47 }, bearingDeg: 0, widthM: 2000, heightM: 2000 },
            }),
            upstreamArea({ upstreamId: 'point', sources: [{ type: 'openstreetmap', id: 'relation/2' }] }),
            upstreamArea({ upstreamId: 'nowhere', sources: [{ type: 'openstreetmap', id: 'relation/3' }], geometryExtent: undefined }),
        ];

        await useCase.execute();

        const { byId } = index.current();
        expect(byId.get('osm-relation-1')!.region.areaKm2()).toBeCloseTo(16, 0);
        expect(byId.get('osm-relation-2')!.region.areaKm2()).toBeCloseTo(36, 0);
        expect(byId.has('osm-relation-3')).toBe(false);
    });

    it('keeps the area with more lifts on duplicate IDs', async () => {
        const { source, features, index, useCase } = setup();
        const sources = [{ type: 'openstreetmap', id: 'relation/7' }];
        source.skiAreaList = [
            upstreamArea({ upstreamId: 'small', name: 'Small', sources }),
            upstreamArea({ upstreamId: 'big', name: 'Big', sources }),
        ];
        source.liftList = [
            lift('big', [
                [9.88, 47.28],
                [9.89, 47.29],
            ]),
        ];

        const result = await useCase.execute();

        expect(result).toMatchObject({ skiAreas: 1, duplicateIds: 1 });
        expect(index.current().byId.get('osm-relation-7')!.name).toBe('Big');
        expect(features.stored.get('osm-relation-7')!.lifts).toHaveLength(1);
    });

    it('restores the stored catalog and skips an unchanged build', async () => {
        const { source, catalog, index, useCase } = setup();
        const version = catalogVersion({ version: source.version });
        catalog.stored = { version, importedAt: new Date(0), areas: [skiArea({ name: 'Stored' })] };

        expect(await useCase.execute()).toEqual({ status: 'up-to-date', version });
        expect(index.current().entries).toHaveLength(1);
        expect(catalog.saves).toBe(0);
    });

    it('keeps the previous catalog when an import fails', async () => {
        const { source, catalog, index, useCase } = setup();
        catalog.stored = { version: 'old', importedAt: new Date(0), areas: [skiArea({ name: 'Stored' })] };
        source.fail = true;

        await expect(useCase.execute()).rejects.toThrow('upstream down');
        expect(index.version).toBe('old');

        source.fail = false;
        await expect(useCase.execute()).rejects.toThrow('no matching ski areas');
        expect(index.version).toBe('old');
        expect(catalog.saves).toBe(0);
    });
});
