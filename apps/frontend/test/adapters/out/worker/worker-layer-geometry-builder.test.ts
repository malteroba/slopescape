import { describe, expect, it } from 'vitest';
import {
    LayerWorkerHandler,
    type LayerWorkerRequest,
    type LayerWorkerResponse,
    geometryTransferables,
    responseTransferables,
} from '@/adapters/out/worker/layer-geometry-protocol';
import { SameThreadLayerGeometryBuilder } from '@/adapters/out/worker/same-thread-layer-geometry-builder';
import { type LayerWorkerEndpoint, WorkerLayerGeometryBuilder } from '@/adapters/out/worker/worker-layer-geometry-builder';
import { type LayerBuild, buildLayerGeometry } from '@/domain/layers/layer-build';
import { layerGeometry } from '@/domain/layers/layer-geometry';
import type { SkiFeature } from '@/domain/map-data/ski-feature';
import { bareGround, landCoverSurface } from '@/domain/map-features/land-cover-surface';
import { withEstimatedDifficulties } from '@/domain/ski/difficulty-estimate';
import { landCoverSurfaceStyle, DEFAULT_RENDERING_STYLE as style } from '@/domain/style/rendering-style';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainLight } from '@/domain/terrain/terrain-light';
import { buildTerrainMesh, buildTerrainMeshFrom } from '@/domain/terrain/terrain-mesh';
import { buildTerrainModel, simplifyTerrainModel } from '@/domain/terrain/terrain-model';
import { FakeLandCoverRasterizer, rampGrid } from '~/fakes/fake-ports';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const model = buildTerrainModel(rampGrid(bbox), new HypsometricPalette());
const build: Extract<LayerBuild, { kind: 'avalanche-barriers' }> = {
    kind: 'avalanche-barriers',
    barriers: [
        {
            id: 'way/1',
            line: [
                { lon: 9.86, lat: 47.3 },
                { lon: 9.9, lat: 47.31 },
            ],
        },
    ],
    style,
};

/** Runs the worker handler behind cloned messages; answers only when `reply` is called. */
class FakeWorker implements LayerWorkerEndpoint {
    readonly posted: LayerWorkerRequest[] = [];
    private readonly handler = new LayerWorkerHandler(new FakeLandCoverRasterizer());
    onmessage: ((event: MessageEvent<LayerWorkerResponse>) => void) | null = null;
    onerror: ((event: ErrorEvent) => void) | null = null;
    private readonly pending: (LayerWorkerResponse | Promise<LayerWorkerResponse>)[] = [];

    postMessage(message: LayerWorkerRequest): void {
        this.posted.push(message);
        const response = this.handler.handle(structuredClone(message));
        if (response) this.pending.push(response);
    }

    /** Delivers the oldest pending response. */
    reply(): void {
        const deliver = (data: LayerWorkerResponse): void => this.onmessage?.({ data } as MessageEvent<LayerWorkerResponse>);
        const response = this.pending.shift();
        if (response instanceof Promise) void response.then(deliver);
        else if (response) deliver(response);
    }
}

describe('WorkerLayerGeometryBuilder (ADR-0021)', () => {
    it('posts the terrain once and builds the layers on it one at a time', async () => {
        const worker = new FakeWorker();
        const builder = new WorkerLayerGeometryBuilder(worker);

        const first = builder.build(build, model);
        const second = builder.build(build, model);
        expect(worker.posted.map(({ type }) => type)).toEqual(['terrain', 'build']);
        worker.reply();
        await expect(first).resolves.toEqual(buildLayerGeometry(build, model));
        expect(worker.posted.map(({ type }) => type)).toEqual(['terrain', 'build', 'build']);
        worker.reply();
        await expect(second).resolves.toEqual(buildLayerGeometry(build, model));
    });

    it('estimates run difficulties on the posted terrain in the same queue (ADR-0032)', async () => {
        const worker = new FakeWorker();
        const builder = new WorkerLayerGeometryBuilder(worker);
        const features: SkiFeature[] = [{ kind: 'run', uses: ['downhill'], isArea: false, lines: [build.barriers[0]!.line] }];

        const layer = builder.build(build, model);
        const estimated = builder.estimate(features, model);
        worker.reply();
        await layer;
        expect(worker.posted.map(({ type }) => type)).toEqual(['terrain', 'build', 'estimate']);
        worker.reply();
        await expect(estimated).resolves.toEqual(withEstimatedDifficulties(features, model));
        await expect(new SameThreadLayerGeometryBuilder().estimate(features, model)).resolves.toEqual(
            withEstimatedDifficulties(features, model)
        );
    });

    it('builds terrain meshes in the same queue (ADR-0023)', async () => {
        const worker = new FakeWorker();
        const builder = new WorkerLayerGeometryBuilder(worker);
        const values = Float32Array.from({ length: 25 }, (_, i) => ((i * 7) % 5) * 10);
        const input = { elevations: values, width: 5, height: 5, maxErrorM: 1, cellX: 10, cellZ: 10 };

        const layer = builder.build(build, model);
        const mesh = builder.build(input);
        worker.reply();
        await layer;
        expect(worker.posted.map(({ type }) => type)).toEqual(['terrain', 'build', 'mesh']);
        worker.reply();

        await expect(mesh).resolves.toEqual(buildTerrainMeshFrom(input));
    });

    it('bakes the terrain light on the posted terrain in the same queue (ADR-0040)', async () => {
        const worker = new FakeWorker();
        const builder = new WorkerLayerGeometryBuilder(worker);

        const layer = builder.build(build, model);
        const light = builder.bake(model, { maxSize: 2, sunAzimuthDegrees: 90 });
        worker.reply();
        await layer;
        expect(worker.posted.map(({ type }) => type)).toEqual(['terrain', 'build', 'light']);
        worker.reply();

        await expect(light).resolves.toEqual(buildTerrainLight(model, { maxSize: 2, sunAzimuthDegrees: 90 }));
        expect(worker.posted.at(-1)).toMatchObject({ options: { maxSize: 2, sunAzimuthDegrees: 90 } });
        await expect(new SameThreadLayerGeometryBuilder().bake(model)).resolves.toEqual(buildTerrainLight(model));
    });

    it('shares the terrain light between the workers (ADR-0045)', async () => {
        const workers = [new FakeWorker(), new FakeWorker(), new FakeWorker()];
        const light = new WorkerLayerGeometryBuilder(...workers).bake(model);

        expect(workers.map(({ posted }) => posted.map(({ type }) => type))).toEqual(workers.map(() => ['terrain', 'light']));
        for (const worker of workers.reverse()) worker.reply();

        await expect(light).resolves.toEqual(buildTerrainLight(model));
    });

    it('posts the terrain without the colours and texture coordinates of the renderer', () => {
        const worker = new FakeWorker();
        void new WorkerLayerGeometryBuilder(worker).build(build, model);

        expect(worker.posted[0]).toMatchObject({
            type: 'terrain',
            model: { positions: model.positions, colors: new Float32Array(0), uvs: new Float32Array(0) },
        });
    });

    it('computes the ground and draws the land cover on the posted terrain (ADR-0045)', async () => {
        const grid = rampGrid(bbox);
        const lowPoly = simplifyTerrainModel(model, buildTerrainMesh(grid.values, grid.width, grid.height, 1));
        const input = {
            bbox,
            landCover: { features: [], attribution: 'land cover data' },
            clearings: { skiFeatures: [], buildings: [], roads: [], water: [] },
            cliffs: [],
            style: landCoverSurfaceStyle(style),
            aisleStyle: style,
            maxSize: 64,
        };
        const expected = landCoverSurface(input, lowPoly);
        const worker = new FakeWorker();
        const builder = new WorkerLayerGeometryBuilder(worker);

        const ground = builder.buildGround(lowPoly, landCoverSurfaceStyle(style));
        worker.reply();
        await expect(ground).resolves.toEqual(bareGround(lowPoly, landCoverSurfaceStyle(style)));
        const cover = builder.buildLandCover(input, lowPoly);
        worker.reply();

        const { image, groundColors } = await cover;
        expect(worker.posted.map(({ type }) => type)).toEqual(['terrain', 'ground', 'land-cover']);
        expect(groundColors).toEqual(expected.groundColors);
        expect(image).toMatchObject({ width: expected.drawing.width, height: expected.drawing.height });
        const sameThread = await new SameThreadLayerGeometryBuilder(new FakeLandCoverRasterizer()).buildLandCover(input, lowPoly);
        expect(sameThread.groundColors).toEqual(expected.groundColors);
        // both are handed over without copying
        const covered = { type: 'covered' as const, jobId: 1, surface: { image, groundColors } };
        expect(responseTransferables(covered)).toEqual([image, groundColors.buffer]);
    });

    it('rejects when the land cover cannot be drawn', async () => {
        const worker = new FakeWorker();
        const builder = new WorkerLayerGeometryBuilder(worker);

        const cover = builder.buildLandCover(null as never, model);
        worker.reply();

        await expect(cover).rejects.toThrow();
    });

    it('posts a new terrain when the model changes', async () => {
        const worker = new FakeWorker();
        const builder = new WorkerLayerGeometryBuilder(worker);
        const other = buildTerrainModel(rampGrid(bbox, 4, 4), new HypsometricPalette());

        const first = builder.build(build, model);
        worker.reply();
        await first;
        const second = builder.build(build, other);
        worker.reply();
        await second;

        expect(worker.posted.map(({ type }) => type)).toEqual(['terrain', 'build', 'terrain', 'build']);
    });

    it('drops jobs aborted while waiting without sending them', async () => {
        const worker = new FakeWorker();
        const builder = new WorkerLayerGeometryBuilder(worker);
        const controller = new AbortController();

        const running = builder.build(build, model);
        const waiting = builder.build(build, model, { signal: controller.signal });
        controller.abort(new Error('superseded'));
        worker.reply();
        await running;

        await expect(waiting).rejects.toThrow('superseded');
        expect(worker.posted.filter(({ type }) => type === 'build')).toHaveLength(1);
    });

    describe('with several workers (ADR-0045)', () => {
        const typesOf = (worker: FakeWorker): string[] => worker.posted.map(({ type }) => type);

        it('builds in parallel, each worker with its own copy of the terrain and one job at a time', async () => {
            const [one, two] = [new FakeWorker(), new FakeWorker()];
            const builder = new WorkerLayerGeometryBuilder(one, two);

            const first = builder.build(build, model);
            const second = builder.build(build, model);
            const third = builder.build(build, model);
            expect(typesOf(one)).toEqual(['terrain', 'build']);
            expect(typesOf(two)).toEqual(['terrain', 'build']);

            two.reply();
            await expect(second).resolves.toEqual(buildLayerGeometry(build, model));
            expect(typesOf(one)).toEqual(['terrain', 'build']);
            expect(typesOf(two)).toEqual(['terrain', 'build', 'build']);
            two.reply();
            await third;
            one.reply();
            await first;
        });

        it('takes urgent layers and the estimates before the other waiting jobs', async () => {
            const worker = new FakeWorker();
            const builder = new WorkerLayerGeometryBuilder(worker);
            const done: string[] = [];
            const track = (name: string, job: Promise<unknown>): Promise<unknown> => job.then(() => done.push(name));

            const jobs = [
                track('running', builder.build(build, model)),
                track('light', builder.bake(model)),
                track('layer', builder.build(build, model)),
                track('urgent', builder.build(build, model, { urgent: true })),
                track('estimate', builder.estimate([], model)),
            ];
            for (let i = 0; i < jobs.length; i++) {
                worker.reply();
                await new Promise((settled) => setTimeout(settled));
            }
            await Promise.all(jobs);

            expect(done).toEqual(['running', 'urgent', 'estimate', 'light', 'layer']);
        });

        it('goes on with the other workers when one fails', async () => {
            const [one, two] = [new FakeWorker(), new FakeWorker()];
            const builder = new WorkerLayerGeometryBuilder(one, two);

            const first = builder.build(build, model);
            const second = builder.build(build, model);
            one.onerror?.({ message: 'out of memory' } as ErrorEvent);
            two.reply();

            await expect(first).rejects.toThrow('Layer worker failed: out of memory');
            await expect(second).resolves.toEqual(buildLayerGeometry(build, model));
        });
    });

    it('rejects with the error of a failed build', async () => {
        const worker = new FakeWorker();
        const builder = new WorkerLayerGeometryBuilder(worker);
        const broken = { ...build, barriers: null } as unknown as LayerBuild;

        const result = builder.build(broken, model);
        worker.reply();

        await expect(result).rejects.toThrow();
    });
});

describe('LayerWorkerHandler', () => {
    it('refuses builds on a terrain it does not have', () => {
        const response = new LayerWorkerHandler().handle({ type: 'build', jobId: 1, terrainId: 7, build });

        expect(response).toEqual({ type: 'failed', jobId: 1, message: 'Terrain of the layer is not loaded' });
    });

    it('lists every geometry buffer once for transfer', () => {
        const geometry = buildLayerGeometry(build, model);

        const buffers = geometryTransferables(geometry);

        const tile = geometry.smallObjects[0]!;
        expect(buffers).toContain(tile.mesh.positions.buffer);
        expect(buffers).toContain(tile.mesh.colors.buffer);
        expect(new Set(buffers).size).toBe(buffers.length);
    });

    it('transfers the outlines of the surfaces and the added ground too', () => {
        const line = { positions: new Float32Array(6), colors: new Float32Array(6), width: 1, opacity: 1 };
        const surface = {
            positions: new Float32Array(3),
            colors: new Float32Array(3),
            indices: new Uint32Array(3),
            opacity: 1,
            outline: line,
        };

        const ground = new Float32Array(9);
        const buffers = geometryTransferables(layerGeometry({ surfaces: [surface], ground }));

        expect(buffers).toContain(line.positions.buffer);
        expect(buffers).toContain(surface.indices.buffer);
        expect(buffers).toContain(ground.buffer);
    });
});

describe('SameThreadLayerGeometryBuilder', () => {
    it('builds directly and honours an aborted signal', async () => {
        const builder = new SameThreadLayerGeometryBuilder();

        await expect(builder.build(build, model)).resolves.toEqual(buildLayerGeometry(build, model));
        await expect(builder.build(build, model, { signal: AbortSignal.abort(new Error('stale')) })).rejects.toThrow('stale');
    });
});
