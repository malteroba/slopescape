import type { LayerBuildOptions, LayerGeometryBuilder } from '@/application/ports/layer-geometry-builder';
import type { RunDifficultyEstimateOptions, RunDifficultyEstimator } from '@/application/ports/run-difficulty-estimator';
import type { LandCoverImage, SurfaceBuildOptions, SurfaceBuilder } from '@/application/ports/surface-builder';
import type { TerrainLightBakeOptions, TerrainLightBaker } from '@/application/ports/terrain-light-baker';
import type { TerrainMeshBuildOptions, TerrainMeshBuilder } from '@/application/ports/terrain-mesh-builder';
import type { LayerBuild } from '@/domain/layers/layer-build';
import type { LayerGeometry } from '@/domain/layers/layer-geometry';
import type { LandCoverSurfaceStyle } from '@/domain/map-data/land-cover';
import type { SkiFeature } from '@/domain/map-data/ski-feature';
import type { LandCoverSurfaceInput } from '@/domain/map-features/land-cover-surface';
import { type TerrainLight, type TerrainLightOptions, type TerrainLightStrip, joinTerrainLight } from '@/domain/terrain/terrain-light';
import type { TerrainMesh, TerrainMeshInput } from '@/domain/terrain/terrain-mesh';
import type { TerrainModel } from '@/domain/terrain/terrain-model';
import type { LayerWorkerRequest, LayerWorkerResponse } from './layer-geometry-protocol';

/** The part of `Worker` used here. */
export interface LayerWorkerEndpoint {
    postMessage(message: LayerWorkerRequest): void;
    onmessage: ((event: MessageEvent<LayerWorkerResponse>) => void) | null;
    onerror: ((event: ErrorEvent) => void) | null;
}

type Job = {
    signal: AbortSignal | undefined;
    /** Runs before the waiting jobs that are not urgent. */
    urgent: boolean;
    reject(error: unknown): void;
} & (
    | { kind: 'layer'; build: LayerBuild; model: TerrainModel; resolve(geometry: LayerGeometry): void }
    | { kind: 'mesh'; input: TerrainMeshInput; resolve(mesh: TerrainMesh): void }
    | { kind: 'estimate'; features: readonly SkiFeature[]; model: TerrainModel; resolve(features: SkiFeature[]): void }
    | { kind: 'light'; model: TerrainModel; strip: TerrainLightStrip; options: TerrainLightOptions; resolve(light: TerrainLight): void }
    | { kind: 'ground'; style: LandCoverSurfaceStyle; model: TerrainModel; resolve(facetColors: Float32Array): void }
    | { kind: 'land-cover'; input: LandCoverSurfaceInput; model: TerrainModel; resolve(surface: LandCoverImage): void }
);

/** A worker with the job it runs and the terrain it holds. */
interface Slot {
    readonly worker: LayerWorkerEndpoint;
    running: { jobId: number; job: Job } | undefined;
    postedTerrainId: number | undefined;
}

/**
 * Builds layer geometry (ADR-0021), terrain meshes (ADR-0023), the terrain light (ADR-0040) and the land-cover surface in
 * a pool of Web Workers (ADR-0045). All share one queue: a free worker takes the oldest urgent job, else the oldest one, and runs one at a time.
 * The terrain is posted once per model and worker; jobs aborted while waiting are dropped without being sent.
 */
export class WorkerLayerGeometryBuilder
    implements LayerGeometryBuilder, TerrainMeshBuilder, RunDifficultyEstimator, TerrainLightBaker, SurfaceBuilder
{
    private readonly queue: Job[] = [];
    private readonly slots: readonly Slot[];
    private readonly terrainIds = new WeakMap<TerrainModel, number>();
    private nextId = 1;

    constructor(...workers: readonly LayerWorkerEndpoint[]) {
        this.slots = workers.map((worker) => {
            const slot: Slot = { worker, running: undefined, postedTerrainId: undefined };
            worker.onmessage = (event) => this.finish(slot, event.data);
            worker.onerror = (event) => {
                slot.running?.job.reject(new Error(`Layer worker failed: ${event.message}`));
                slot.running = undefined;
                this.next();
            };
            return slot;
        });
    }

    build(build: LayerBuild, model: TerrainModel, options?: LayerBuildOptions): Promise<LayerGeometry>;
    build(input: TerrainMeshInput, options?: TerrainMeshBuildOptions): Promise<TerrainMesh>;
    build(
        what: LayerBuild | TerrainMeshInput,
        modelOrOptions?: TerrainModel | TerrainMeshBuildOptions,
        options: LayerBuildOptions = {}
    ): Promise<LayerGeometry | TerrainMesh> {
        return new Promise((resolve, reject) => {
            if ('elevations' in what) {
                const signal = (modelOrOptions as TerrainMeshBuildOptions | undefined)?.signal;
                this.queue.push({ kind: 'mesh', input: what, signal, urgent: true, resolve, reject });
            } else {
                this.queue.push({
                    kind: 'layer',
                    build: what,
                    model: modelOrOptions as TerrainModel,
                    signal: options.signal,
                    urgent: options.urgent ?? false,
                    resolve,
                    reject,
                });
            }
            this.next();
        });
    }

    /** Missing run difficulties on the terrain (ADR-0032); urgent, as the runs wait for them. */
    estimate(features: readonly SkiFeature[], model: TerrainModel, options: RunDifficultyEstimateOptions = {}): Promise<SkiFeature[]> {
        return new Promise((resolve, reject) => {
            this.queue.push({ kind: 'estimate', features, model, signal: options.signal, urgent: true, resolve, reject });
            this.next();
        });
    }

    /** Cast shadows and sky visibility of the terrain (ADR-0040): one strip per worker, each queued like a layer. */
    async bake(model: TerrainModel, options: TerrainLightBakeOptions = {}): Promise<TerrainLight> {
        const count = this.slots.length;
        return joinTerrainLight(await Promise.all(this.slots.map((_, index) => this.bakeStrip(model, { index, count }, options))));
    }

    private bakeStrip(
        model: TerrainModel,
        strip: TerrainLightStrip,
        { signal, ...options }: TerrainLightBakeOptions
    ): Promise<TerrainLight> {
        return new Promise((resolve, reject) => {
            this.queue.push({ kind: 'light', model, strip, options, signal, urgent: false, resolve, reject });
            this.next();
        });
    }

    /** Urgent: the terrain shows its elevation colours until then. */
    buildGround(model: TerrainModel, style: LandCoverSurfaceStyle, options: SurfaceBuildOptions = {}): Promise<Float32Array> {
        return new Promise((resolve, reject) => {
            this.queue.push({ kind: 'ground', style, model, signal: options.signal, urgent: true, resolve, reject });
            this.next();
        });
    }

    /** Urgent, as it covers the whole terrain. */
    buildLandCover(input: LandCoverSurfaceInput, model: TerrainModel, options: SurfaceBuildOptions = {}): Promise<LandCoverImage> {
        return new Promise((resolve, reject) => {
            this.queue.push({ kind: 'land-cover', input, model, signal: options.signal, urgent: true, resolve, reject });
            this.next();
        });
    }

    /** Hands waiting jobs to the free workers. */
    private next(): void {
        for (const slot of this.slots) {
            if (slot.running) continue;
            const job = this.takeJob();
            if (!job) return;
            this.run(slot, job);
        }
    }

    /** The next job that is still needed; aborted ones reject. */
    private takeJob(): Job | undefined {
        while (this.queue.length > 0) {
            const urgent = this.queue.findIndex((waiting) => waiting.urgent);
            const [job] = this.queue.splice(Math.max(urgent, 0), 1);
            if (!job?.signal?.aborted) return job;
            job.reject(job.signal.reason);
        }
        return undefined;
    }

    private run(slot: Slot, job: Job): void {
        const { worker } = slot;
        const jobId = this.nextId++;
        slot.running = { jobId, job };
        if (job.kind === 'mesh') {
            worker.postMessage({ type: 'mesh', jobId, input: job.input });
            return;
        }
        const terrainId = this.terrainId(job.model);
        if (terrainId !== slot.postedTerrainId) {
            worker.postMessage({ type: 'terrain', terrainId, model: withoutAppearance(job.model) });
            slot.postedTerrainId = terrainId;
        }
        if (job.kind === 'estimate') worker.postMessage({ type: 'estimate', jobId, terrainId, features: job.features });
        else if (job.kind === 'light')
            worker.postMessage({
                type: 'light',
                jobId,
                terrainId,
                strip: job.strip,
                options: job.options,
            });
        else if (job.kind === 'ground') worker.postMessage({ type: 'ground', jobId, terrainId, style: job.style });
        else if (job.kind === 'land-cover') worker.postMessage({ type: 'land-cover', jobId, terrainId, input: job.input });
        else worker.postMessage({ type: 'build', jobId, terrainId, build: job.build });
    }

    private finish(slot: Slot, response: LayerWorkerResponse): void {
        if (slot.running?.jobId !== response.jobId) return;
        const { job } = slot.running;
        slot.running = undefined;
        if (response.type === 'built' && job.kind === 'layer') job.resolve(response.geometry);
        else if (response.type === 'meshed' && job.kind === 'mesh') job.resolve(response.mesh);
        else if (response.type === 'estimated' && job.kind === 'estimate') job.resolve(response.features);
        else if (response.type === 'lit' && job.kind === 'light') job.resolve(response.light);
        else if (response.type === 'grounded' && job.kind === 'ground') job.resolve(response.facetColors);
        else if (response.type === 'covered' && job.kind === 'land-cover') job.resolve(response.surface);
        else job.reject(new Error(response.type === 'failed' ? response.message : `Unexpected worker response ${response.type}`));
        this.next();
    }

    private terrainId(model: TerrainModel): number {
        let id = this.terrainIds.get(model);
        if (id === undefined) {
            id = this.nextId++;
            this.terrainIds.set(model, id);
        }
        return id;
    }
}

/** Colours and texture coordinates are for the renderer only; without them half as much is copied to each worker. */
const withoutAppearance = (model: TerrainModel): TerrainModel => ({ ...model, colors: new Float32Array(0), uvs: new Float32Array(0) });
