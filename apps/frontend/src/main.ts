import { HardcodedRegionSelector } from '@/adapters/in/region/hardcoded-region-selector';
import { DomSkiAreaSearchBox } from '@/adapters/in/ui/dom-ski-area-search-box';
import { DomTextureModeSelector } from '@/adapters/in/ui/dom-texture-mode-selector';
import { DomViewControls } from '@/adapters/in/ui/dom-view-controls';
import { DomAttributionView } from '@/adapters/out/dom/dom-attribution-view';
import { DomStatusView } from '@/adapters/out/dom/dom-status-view';
import { HttpSkiAreaCatalog } from '@/adapters/out/http/http-ski-area-catalog';
import { HttpTerrainRepository } from '@/adapters/out/http/http-terrain-repository';
import { HttpTextureRepository } from '@/adapters/out/http/http-texture-repository';
import { ThreeSceneRenderer } from '@/adapters/out/three/three-scene-renderer';
import { SurfacePainter } from '@/application/services/surface-painter';
import { ViewerState } from '@/application/services/viewer-state';
import { ResetViewUseCase } from '@/application/usecases/reset-view-use-case';
import { SearchSkiAreasUseCase } from '@/application/usecases/search-ski-areas-use-case';
import { SelectRegionUseCase } from '@/application/usecases/select-region-use-case';
import { SetTextureModeUseCase } from '@/application/usecases/set-texture-mode-use-case';
import './style.css';

function byId<T extends HTMLElement = HTMLElement>(id: string): T {
    const element = document.getElementById(id);
    if (!element) throw new Error(`Missing element #${id}`);
    return element as T;
}

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? '';
/** Elevation scale factor (1 = true proportions); try e.g. 1.5–2 to emphasise the relief. */
const VERTICAL_EXAGGERATION = 1;
const state = new ViewerState();
const renderer = new ThreeSceneRenderer(byId('viewport'));
const status = new DomStatusView(byId('status'));
const attributions = new DomAttributionView(byId('attribution'));
const painter = new SurfacePainter(
    { textures: new HttpTextureRepository(apiBaseUrl), renderer, status, attributions, state },
    { maxTextureSize: 4096 }
);

const selectRegion = new SelectRegionUseCase(
    { terrain: new HttpTerrainRepository(apiBaseUrl), renderer, status, attributions, state, painter },
    { maxGridSize: 512, verticalExaggeration: VERTICAL_EXAGGERATION }
);

new DomViewControls(byId<HTMLButtonElement>('reset-view'), new ResetViewUseCase(state, renderer)).start();
new DomTextureModeSelector(byId<HTMLSelectElement>('texture-mode'), new SetTextureModeUseCase(state, painter), state.textureMode).start();
// M3a: selecting a ski area has no effect yet; M3b loads its region.
new DomSkiAreaSearchBox(byId('search'), new SearchSkiAreasUseCase(new HttpSkiAreaCatalog(apiBaseUrl)), (area) =>
    console.info('Selected ski area', area)
).start();
void new HardcodedRegionSelector(selectRegion).start();
