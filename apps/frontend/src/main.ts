import { HardcodedRegionSelector } from '@/adapters/in/region/hardcoded-region-selector';
import { DomViewControls } from '@/adapters/in/ui/dom-view-controls';
import { DomAttributionView } from '@/adapters/out/dom/dom-attribution-view';
import { DomStatusView } from '@/adapters/out/dom/dom-status-view';
import { HttpTerrainRepository } from '@/adapters/out/http/http-terrain-repository';
import { ThreeSceneRenderer } from '@/adapters/out/three/three-scene-renderer';
import { ViewerState } from '@/application/services/viewer-state';
import { ResetViewUseCase } from '@/application/usecases/reset-view-use-case';
import { SelectRegionUseCase } from '@/application/usecases/select-region-use-case';
import './style.css';

function byId<T extends HTMLElement = HTMLElement>(id: string): T {
    const element = document.getElementById(id);
    if (!element) throw new Error(`Missing element #${id}`);
    return element as T;
}

const state = new ViewerState();
const renderer = new ThreeSceneRenderer(byId('viewport'));

const selectRegion = new SelectRegionUseCase(
    {
        terrain: new HttpTerrainRepository(import.meta.env.VITE_API_BASE_URL ?? ''),
        renderer,
        status: new DomStatusView(byId('status')),
        attributions: new DomAttributionView(byId('attribution')),
        state,
    },
    { maxGridSize: 512 }
);

new DomViewControls(byId<HTMLButtonElement>('reset-view'), new ResetViewUseCase(state, renderer)).start();
void new HardcodedRegionSelector(selectRegion).start();
