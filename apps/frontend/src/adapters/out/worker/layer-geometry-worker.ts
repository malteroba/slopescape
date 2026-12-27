/// <reference lib="webworker" />
import { LayerWorkerHandler, type LayerWorkerRequest, responseTransferables } from './layer-geometry-protocol';

// Entry point of the geometry worker: layers (ADR-0021), terrain meshes (ADR-0023) and the land-cover surface (ADR-0045); started by `WorkerLayerGeometryBuilder`.
const scope = self as unknown as DedicatedWorkerGlobalScope;
const handler = new LayerWorkerHandler();

async function respond(request: LayerWorkerRequest): Promise<void> {
    const response = await handler.handle(request);
    if (!response) return;
    scope.postMessage(response, responseTransferables(response));
}

scope.addEventListener('message', (event: MessageEvent<LayerWorkerRequest>) => void respond(event.data));
