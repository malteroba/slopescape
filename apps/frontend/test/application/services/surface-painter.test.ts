import { describe, expect, it } from 'vitest';
import { SurfacePainter } from '@/application/services/surface-painter';
import { ViewerState } from '@/application/services/viewer-state';
import { snowCover } from '@/domain/map-features/snow';
import type { TextureMode } from '@/domain/settings/texture-mode';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import { slopeColors } from '@/domain/style/slope';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainMesh } from '@/domain/terrain/terrain-mesh';
import { buildTerrainModel, simplifyTerrainModel } from '@/domain/terrain/terrain-model';
import {
    FakeAttributionView,
    FakeBuildingRepository,
    FakeLandCoverRasterizer,
    FakeLandCoverRepository,
    FakeSceneRenderer,
    FakeSkiFeatureRepository,
    FakeStatusView,
    FakeSurfaceBuilder,
    FakeTextureRepository,
    fakeRegionData,
    fakeTexture,
    rampGrid,
} from '~/fakes/fake-ports';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };

interface Setup {
    textures: FakeTextureRepository;
    landCover: FakeLandCoverRepository;
    skiFeatures: FakeSkiFeatureRepository;
    buildings: FakeBuildingRepository;
    rasterizer: FakeLandCoverRasterizer;
    surfaces: FakeSurfaceBuilder;
    renderer: FakeSceneRenderer;
    status: FakeStatusView;
    attributions: FakeAttributionView;
    state: ViewerState;
    painter: SurfacePainter;
}

function setup(mode: TextureMode, withTerrain = true, skiAreaId?: string): Setup {
    const rasterizer = new FakeLandCoverRasterizer();
    const deps = {
        textures: new FakeTextureRepository(),
        rasterizer,
        surfaces: new FakeSurfaceBuilder(rasterizer),
        renderer: new FakeSceneRenderer(),
        status: new FakeStatusView(),
        attributions: new FakeAttributionView(),
        state: new ViewerState(mode),
    };
    const sources = {
        landCover: new FakeLandCoverRepository(),
        skiFeatures: new FakeSkiFeatureRepository(),
        buildings: new FakeBuildingRepository(),
    };
    if (withTerrain) {
        const model = buildTerrainModel(rampGrid(bbox), new HypsometricPalette());
        const data = fakeRegionData({ bbox, ...(skiAreaId !== undefined && { skiAreaId }) }, sources);
        deps.state.setTerrain({ bbox, data, model, attribution: 'terrain' });
    }
    return { ...deps, ...sources, painter: new SurfacePainter(deps, { maxTextureSize: 2048 }) };
}

describe('SurfacePainter', () => {
    it('does nothing without terrain', async () => {
        const deps = setup('aerial', false);

        await deps.painter.paint();

        expect(deps.textures.requests).toEqual([]);
        expect(deps.renderer.surfaces).toEqual([]);
    });

    it('loads remote textures and shows terrain and texture attributions', async () => {
        const deps = setup('aerial');

        await deps.painter.paint();

        expect(deps.textures.requests).toEqual([{ bbox, style: 'aerial', maxSize: 2048 }]);
        expect(deps.renderer.surfaces).toEqual([{ kind: 'image', image: expect.any(Blob) }]);
        expect(deps.attributions.shown).toEqual([{ onMap: ['aerial attribution'], about: ['terrain'] }]);
        expect(deps.status.events).toEqual(['loading:texture', 'done:texture']);
    });

    it('requests backend textures at their own size when one is set, the land cover keeps maxTextureSize', async () => {
        const deps = setup('aerial');
        const painter = new SurfacePainter(deps, { maxTextureSize: 2048, maxRemoteTextureSize: 8192 });

        await painter.paint();

        expect(deps.textures.requests).toEqual([{ bbox, style: 'aerial', maxSize: 8192 }]);
    });

    it('loads the topo map style from the backend', async () => {
        const deps = setup('topo');

        await deps.painter.paint();

        expect(deps.textures.requests).toEqual([{ bbox, style: 'topo', maxSize: 2048 }]);
    });

    it('applies generated modes as vertex colours without a request', async () => {
        const deps = setup('slope');
        const model = deps.state.terrain!.model;

        await deps.painter.paint();
        deps.state.textureMode = 'elevation';
        await deps.painter.paint();

        expect(deps.textures.requests).toEqual([]);
        expect(deps.renderer.surfaces).toEqual([
            { kind: 'vertex-colors', colors: slopeColors(model) },
            { kind: 'vertex-colors', colors: model.colors },
        ]);
        expect(deps.attributions.shown).toEqual([
            { onMap: [], about: ['terrain'] },
            { onMap: [], about: ['terrain'] },
        ]);
    });

    it('keeps the land cover when the temperatures are laid over it, and follows every change (FR-TEX-008)', async () => {
        const deps = setup('landcover');
        let updates = 0;
        const painter = new SurfacePainter({ ...deps, temperature: { update: async () => void updates++ } });
        const paint = async (mode: TextureMode): Promise<number> => {
            deps.state.textureMode = mode;
            await painter.paint();
            return deps.rasterizer.drawings.length;
        };

        expect(await paint('landcover')).toBe(1);
        expect(await paint('temperature')).toBe(1);
        expect(await paint('landcover')).toBe(1);
        await paint('slope');
        expect(await paint('temperature')).toBe(2);
        expect(updates).toBe(5);
    });

    it('draws the land cover in the browser and shows its attribution', async () => {
        const deps = setup('landcover');
        deps.landCover.result = {
            features: [
                {
                    id: 'way/1',
                    type: 'area',
                    kind: 'forest',
                    rings: [
                        [
                            { lon: 9.85, lat: 47.26 },
                            { lon: 9.9, lat: 47.26 },
                            { lon: 9.9, lat: 47.3 },
                        ],
                    ],
                },
            ],
            attribution: 'land cover data',
        };

        await deps.painter.paint();

        expect(deps.landCover.requests).toEqual([bbox]);
        expect(deps.textures.requests).toEqual([]);
        expect(deps.rasterizer.drawings).toHaveLength(1);
        expect(deps.rasterizer.drawings[0]!.shapes).toEqual([expect.objectContaining({ type: 'fill' })]);
        expect(Math.max(deps.rasterizer.drawings[0]!.width, deps.rasterizer.drawings[0]!.height)).toBeLessThanOrEqual(2048);
        expect(deps.renderer.surfaces).toEqual([
            {
                kind: 'land-cover',
                image: deps.rasterizer.bitmaps[0],
                colors: DEFAULT_RENDERING_STYLE.landCover.colors,
                // the same snow as on the canopy
                forestSnow: snowCover(DEFAULT_RENDERING_STYLE.forest.snowCover, DEFAULT_RENDERING_STYLE.landCover.background),
                groundColors: expect.any(Float32Array),
            },
        ]);
        // the ground below has one colour per terrain sample
        expect(deps.renderer.surfaces[0]).toMatchObject({ groundColors: { length: deps.state.terrain!.model.positions.length } });
        expect(deps.attributions.shown).toEqual([{ onMap: ['land cover data'], about: ['terrain'] }]);
        expect(deps.status.events).toEqual(['loading:texture', 'done:texture']);
    });

    it('colours a low-poly terrain facet by facet and draws the land cover over it (ADR-0023)', async () => {
        const deps = setup('landcover');
        const terrain = deps.state.terrain!;
        const grid = rampGrid(bbox);
        const model = simplifyTerrainModel(terrain.model, buildTerrainMesh(grid.values, grid.width, grid.height, 1));
        deps.state.setTerrain({ ...terrain, model });

        await deps.painter.paint();

        const facetColors = new Float32Array(model.indices.length);
        expect(deps.renderer.surfaces).toEqual([
            { kind: 'facet-colors', colors: expect.any(Float32Array) },
            expect.objectContaining({ kind: 'land-cover', image: deps.rasterizer.bitmaps[0] }),
        ]);
        expect(deps.renderer.surfaces).toMatchObject([
            { colors: { length: facetColors.length } },
            { groundColors: { length: facetColors.length } },
        ]);
    });

    it('replaces the bare ground by the elevation colours when the land cover is unavailable', async () => {
        const deps = setup('landcover');
        const terrain = deps.state.terrain!;
        const grid = rampGrid(bbox);
        const model = simplifyTerrainModel(terrain.model, buildTerrainMesh(grid.values, grid.width, grid.height, 1));
        deps.state.setTerrain({ ...terrain, model });
        deps.landCover.failWith = new Error('overpass down');

        await deps.painter.paint();

        expect(deps.renderer.surfaces.at(-1)).toEqual({ kind: 'vertex-colors', colors: model.colors });
    });

    it('aborts the land cover of a superseded request', async () => {
        const deps = setup('landcover');
        await deps.painter.paint();
        expect(deps.surfaces.signals[0]?.aborted).toBe(false);

        deps.state.textureMode = 'slope';
        await deps.painter.paint();

        expect(deps.surfaces.signals[0]?.aborted).toBe(true);
    });

    describe('forest aisles (FR-FEAT-009)', () => {
        const forest = {
            features: [
                {
                    id: 'way/1',
                    type: 'area' as const,
                    kind: 'forest' as const,
                    rings: [
                        [
                            { lon: 9.85, lat: 47.26 },
                            { lon: 9.9, lat: 47.26 },
                            { lon: 9.9, lat: 47.3 },
                        ],
                    ],
                },
            ],
            attribution: 'land cover data',
        };
        const lift = {
            kind: 'lift' as const,
            lines: [
                [
                    { lon: 9.86, lat: 47.27 },
                    { lon: 9.89, lat: 47.28 },
                ],
            ],
        };
        const clips = (deps: Setup): unknown[] => deps.rasterizer.drawings[0]!.shapes.filter((shape) => shape.type === 'clip');

        it("cuts the ski area's lifts and runs into the forests", async () => {
            const deps = setup('landcover', true, 'osm-relation-1');
            deps.landCover.result = forest;
            deps.skiFeatures.result = { features: [lift], attribution: 'ski data' };

            await deps.painter.paint();

            expect(deps.skiFeatures.requests).toEqual(['osm-relation-1']);
            expect(deps.buildings.requests).toEqual([bbox]);
            expect(clips(deps)).toHaveLength(1);
        });

        it('keeps the forests uncut when ski features and buildings are unavailable', async () => {
            const deps = setup('landcover', true, 'osm-relation-1');
            deps.landCover.result = forest;
            deps.skiFeatures.failWith = new Error('down');
            deps.buildings.failWith = new Error('down');

            await deps.painter.paint();

            expect(clips(deps)).toEqual([]);
            expect(deps.renderer.surfaces).toEqual([expect.objectContaining({ kind: 'land-cover' })]);
        });
    });

    it('shows the elevation colours while the land cover loads after another mode', async () => {
        const deps = setup('slope');
        await deps.painter.paint();

        deps.state.textureMode = 'landcover';
        await deps.painter.paint();

        expect(deps.renderer.surfaces).toEqual([
            { kind: 'vertex-colors', colors: expect.any(Float32Array) },
            { kind: 'vertex-colors', colors: deps.state.terrain!.model.colors },
            expect.objectContaining({ kind: 'land-cover' }),
        ]);
    });

    it('keeps the elevation colours of a new terrain as the placeholder for the land cover', async () => {
        const deps = setup('landcover');
        await deps.painter.paint();

        expect(deps.renderer.surfaces).toEqual([expect.objectContaining({ kind: 'land-cover' })]);
    });

    it('falls back to elevation colours when the land cover is unavailable', async () => {
        const deps = setup('landcover');
        deps.landCover.failWith = new Error('overpass down');

        await deps.painter.paint();

        expect(deps.renderer.surfaces).toEqual([{ kind: 'vertex-colors', colors: deps.state.terrain!.model.colors }]);
        expect(deps.status.events).toEqual(['loading:texture', 'error:Texture unavailable: overpass down', 'done:texture']);
    });

    it('releases land-cover bitmaps of superseded requests', async () => {
        const deps = setup('landcover');

        const first = deps.painter.paint();
        deps.state.textureMode = 'slope';
        await deps.painter.paint();
        await first;

        expect(deps.rasterizer.bitmaps).toEqual([expect.objectContaining({ closed: true })]);
        expect(deps.renderer.surfaces).toEqual([{ kind: 'vertex-colors', colors: expect.any(Float32Array) }]);
    });

    it('falls back to elevation colours and reports texture errors', async () => {
        const deps = setup('aerial');
        deps.textures.failWith = new Error('upstream down');

        await deps.painter.paint();

        expect(deps.renderer.surfaces).toEqual([{ kind: 'vertex-colors', colors: deps.state.terrain!.model.colors }]);
        expect(deps.attributions.shown).toEqual([{ onMap: [], about: ['terrain'] }]);
        expect(deps.status.events).toEqual(['loading:texture', 'error:Texture unavailable: upstream down', 'done:texture']);
    });

    it('drops results of superseded requests', async () => {
        const deps = setup('aerial');
        deps.textures.autoResolve = false;

        const first = deps.painter.paint();
        deps.state.textureMode = 'slope';
        await deps.painter.paint();
        deps.textures.pending[0]!.resolve(fakeTexture('aerial'));
        await first;

        expect(deps.renderer.surfaces).toEqual([{ kind: 'vertex-colors', colors: expect.any(Float32Array) }]);
        expect(deps.attributions.shown).toEqual([{ onMap: [], about: ['terrain'] }]);
    });

    it('ignores failures of superseded requests', async () => {
        const deps = setup('aerial');
        deps.textures.autoResolve = false;

        const first = deps.painter.paint();
        deps.state.textureMode = 'slope';
        await deps.painter.paint();
        deps.textures.pending[0]!.reject(new Error('late'));
        await first;

        expect(deps.renderer.surfaces).toHaveLength(1);
        expect(deps.status.events.some((event) => event.startsWith('error'))).toBe(false);
    });
});
