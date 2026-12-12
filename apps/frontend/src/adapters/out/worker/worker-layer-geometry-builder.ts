import type { LayerBuildOptions, LayerGeometryBuilder } from '@/application/ports/layer-geometry-builder';
import type { LayerBuild } from '@/domain/layer-build';
import type { LayerGeometry } from '@/domain/layer-geometry';
import type { TerrainModel } from '@/domain/terrain-model';
import type { LayerWorkerRequest, LayerWorkerResponse } from './layer-geometry-protocol';

/** The part of `Worker` used here. */
export interface LayerWorkerEndpoint {
    postMessage(message: LayerWorkerRequest): void;
    onmessage: ((event: MessageEvent<LayerWorkerResponse>) => void) | null;
    onerror: ((event: ErrorEvent) => void) | null;
}

interface Job {
    build: LayerBuild;
    model: TerrainModel;
    signal: AbortSignal | undefined;
    resolve(geometry: LayerGeometry): void;
    reject(error: unknown): void;
}

/**
 * Builds layer geometry in a Web Worker (ADR-0021), one job at a time. The terrain is posted once per model; jobs
 * aborted while waiting are dropped without being sent.
 */
export class WorkerLayerGeometryBuilder implements LayerGeometryBuilder {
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

    build(build: LayerBuild, model: TerrainModel, options: LayerBuildOptions = {}): Promise<LayerGeometry> {
        return new Promise((resolve, reject) => {
            this.queue.push({ build, model, signal: options.signal, resolve, reject });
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
        const terrainId = this.terrainId(job.model);
        if (terrainId !== this.postedTerrainId) {
            this.worker.postMessage({ type: 'terrain', terrainId, model: job.model });
            this.postedTerrainId = terrainId;
        }
        const jobId = this.nextId++;
        this.running = { jobId, job };
        this.worker.postMessage({ type: 'build', jobId, terrainId, build: job.build });
    }

    private finish(response: LayerWorkerResponse): void {
        if (this.running?.jobId !== response.jobId) return;
        const { job } = this.running;
        this.running = undefined;
        if (response.type === 'built') job.resolve(response.geometry);
        else job.reject(new Error(response.message));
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
