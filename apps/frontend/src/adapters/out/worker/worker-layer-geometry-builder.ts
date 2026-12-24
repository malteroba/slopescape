import type { LayerBuildOptions, LayerGeometryBuilder } from '@/application/ports/layer-geometry-builder';
import type { RunDifficultyEstimateOptions, RunDifficultyEstimator } from '@/application/ports/run-difficulty-estimator';
import type { TerrainLightBakeOptions, TerrainLightBaker } from '@/application/ports/terrain-light-baker';
import type { TerrainMeshBuildOptions, TerrainMeshBuilder } from '@/application/ports/terrain-mesh-builder';
import type { LayerBuild } from '@/domain/layer-build';
import type { LayerGeometry } from '@/domain/layer-geometry';
import type { SkiFeature } from '@/domain/ski-feature';
import type { TerrainLight } from '@/domain/terrain-light';
import type { TerrainMesh, TerrainMeshInput } from '@/domain/terrain-mesh';
import type { TerrainModel } from '@/domain/terrain-model';
import type { LayerWorkerRequest, LayerWorkerResponse } from './layer-geometry-protocol';

/** The part of `Worker` used here. */
export interface LayerWorkerEndpoint {
    postMessage(message: LayerWorkerRequest): void;
    onmessage: ((event: MessageEvent<LayerWorkerResponse>) => void) | null;
    onerror: ((event: ErrorEvent) => void) | null;
}

type Job = {
    signal: AbortSignal | undefined;
    reject(error: unknown): void;
} & (
    | { kind: 'layer'; build: LayerBuild; model: TerrainModel; resolve(geometry: LayerGeometry): void }
    | { kind: 'mesh'; input: TerrainMeshInput; resolve(mesh: TerrainMesh): void }
    | { kind: 'estimate'; features: readonly SkiFeature[]; model: TerrainModel; resolve(features: SkiFeature[]): void }
    | { kind: 'light'; model: TerrainModel; maxSize: number | undefined; resolve(light: TerrainLight): void }
);

/**
 * Builds layer geometry (ADR-0021), terrain meshes (ADR-0023) and the terrain light (ADR-0040) in a Web Worker, one
 * job at a time. The terrain is posted once per model; jobs aborted while waiting are dropped without being sent.
 */
export class WorkerLayerGeometryBuilder implements LayerGeometryBuilder, TerrainMeshBuilder, RunDifficultyEstimator, TerrainLightBaker {
    private readonly queue: Job[] = [];
    private running: { jobId: number; job: Job } | undefined;
    private readonly terrainIds = new WeakMap<TerrainModel, number>();
    private postedTerrainId: number | undefined;
    private nextId = 1;

    constructor(private readonly worker: LayerWorkerEndpoint) {
        worker.onmessage = (event) => this.finish(event.data);
        worker.onerror = (event) => {
            this.running?.job.reject(new Error(`Layer worker failed: ${event.message}`));
            this.running = undefined;
            this.next();
        };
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
                this.queue.push({ kind: 'mesh', input: what, signal, resolve, reject });
            } else {
                this.queue.push({
                    kind: 'layer',
                    build: what,
                    model: modelOrOptions as TerrainModel,
                    signal: options.signal,
                    resolve,
                    reject,
                });
            }
            this.next();
        });
    }

    /** Missing run difficulties on the terrain (ADR-0032), queued like a layer. */
    estimate(features: readonly SkiFeature[], model: TerrainModel, options: RunDifficultyEstimateOptions = {}): Promise<SkiFeature[]> {
        return new Promise((resolve, reject) => {
            this.queue.push({ kind: 'estimate', features, model, signal: options.signal, resolve, reject });
            this.next();
        });
    }

    /** Cast shadows and sky visibility of the terrain (ADR-0040), queued like a layer. */
    bake(model: TerrainModel, options: TerrainLightBakeOptions = {}): Promise<TerrainLight> {
        return new Promise((resolve, reject) => {
            this.queue.push({ kind: 'light', model, maxSize: options.maxSize, signal: options.signal, resolve, reject });
            this.next();
        });
    }

    private next(): void {
        if (this.running) return;
        let job = this.queue.shift();
        while (job?.signal?.aborted) {
            job.reject(job.signal.reason);
            job = this.queue.shift();
        }
        if (!job) return;
        const jobId = this.nextId++;
        this.running = { jobId, job };
        if (job.kind === 'mesh') {
            this.worker.postMessage({ type: 'mesh', jobId, input: job.input });
            return;
        }
        const terrainId = this.terrainId(job.model);
        if (terrainId !== this.postedTerrainId) {
            this.worker.postMessage({ type: 'terrain', terrainId, model: job.model });
            this.postedTerrainId = terrainId;
        }
        if (job.kind === 'estimate') this.worker.postMessage({ type: 'estimate', jobId, terrainId, features: job.features });
        else if (job.kind === 'light')
            this.worker.postMessage({ type: 'light', jobId, terrainId, ...(job.maxSize !== undefined && { maxSize: job.maxSize }) });
        else this.worker.postMessage({ type: 'build', jobId, terrainId, build: job.build });
    }

    private finish(response: LayerWorkerResponse): void {
        if (this.running?.jobId !== response.jobId) return;
        const { job } = this.running;
        this.running = undefined;
        if (response.type === 'built' && job.kind === 'layer') job.resolve(response.geometry);
        else if (response.type === 'meshed' && job.kind === 'mesh') job.resolve(response.mesh);
        else if (response.type === 'estimated' && job.kind === 'estimate') job.resolve(response.features);
        else if (response.type === 'lit' && job.kind === 'light') job.resolve(response.light);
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
