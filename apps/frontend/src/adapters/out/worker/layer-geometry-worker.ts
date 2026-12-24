/// <reference lib="webworker" />
import { LayerWorkerHandler, type LayerWorkerRequest, responseTransferables } from './layer-geometry-protocol';

// Entry point of the geometry worker: layers (ADR-0021), terrain meshes (ADR-0023) and the land-cover surface (ADR-0045); started by `WorkerLayerGeometryBuilder`.
const scope = self as unknown as DedicatedWorkerGlobalScope;
const handler = new LayerWorkerHandler();

scope.addEventListener('message', async (event: MessageEvent<LayerWorkerRequest>) => {
    const response = await handler.handle(event.data);
    if (!response) return;
    scope.postMessage(response, responseTransferables(response));
});
