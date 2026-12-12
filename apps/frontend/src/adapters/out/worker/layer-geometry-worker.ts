/// <reference lib="webworker" />
import { LayerWorkerHandler, type LayerWorkerRequest, geometryTransferables } from './layer-geometry-protocol';

// Entry point of the layer geometry worker (ADR-0021); started by `WorkerLayerGeometryBuilder`.
const scope = self as unknown as DedicatedWorkerGlobalScope;
const handler = new LayerWorkerHandler();

scope.addEventListener('message', (event: MessageEvent<LayerWorkerRequest>) => {
    const response = handler.handle(event.data);
    if (!response) return;
    scope.postMessage(response, response.type === 'built' ? geometryTransferables(response.geometry) : []);
});
