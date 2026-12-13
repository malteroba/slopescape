/// <reference lib="webworker" />
import { LayerWorkerHandler, type LayerWorkerRequest, responseTransferables } from './layer-geometry-protocol';

// Entry point of the geometry worker: layers (ADR-0021) and terrain meshes (ADR-0023); started by `WorkerLayerGeometryBuilder`.
const scope = self as unknown as DedicatedWorkerGlobalScope;
const handler = new LayerWorkerHandler();

scope.addEventListener('message', (event: MessageEvent<LayerWorkerRequest>) => {
    const response = handler.handle(event.data);
    if (!response) return;
    scope.postMessage(response, responseTransferables(response));
});
