import { DomLabelCategoryToggles } from '@/adapters/in/ui/dom-label-category-toggles';
import { DomObjectCategoryToggles } from '@/adapters/in/ui/dom-object-category-toggles';
import { DomRunCategoryToggles } from '@/adapters/in/ui/dom-run-category-toggles';
import { DomTextureModeSelector } from '@/adapters/in/ui/dom-texture-mode-selector';
import type { RegionLoader } from '@/application/services/region-loader';
import type { SurfacePainter } from '@/application/services/surface-painter';
import type { ViewerState } from '@/application/services/viewer-state';
import { SetLabelCategoriesUseCase } from '@/application/usecases/set-label-categories-use-case';
import { SetObjectCategoriesUseCase } from '@/application/usecases/set-object-categories-use-case';
import { SetRunCategoriesUseCase } from '@/application/usecases/set-run-categories-use-case';
import { SetTextureModeUseCase } from '@/application/usecases/set-texture-mode-use-case';
import { byId } from './page-element';
import type { ViewerStores } from './viewer-state-composition';

export interface LayerPanelOptions {
    state: ViewerState;
    stores: Pick<ViewerStores, 'textureModes' | 'runCategories' | 'labelCategories' | 'objectCategories'>;
    painter: SurfacePainter;
    loader: RegionLoader;
}

/** The panel for the ground's texture and the shown runs, labels and objects. */
export function startLayerPanel({ state, stores, painter, loader }: LayerPanelOptions): void {
    const layerPanel = new DomTextureModeSelector(
        byId('layers'),
        new SetTextureModeUseCase(state, painter, stores.textureModes),
        state.textureMode
    );
    layerPanel.start();
    layerPanel.addSection(
        new DomRunCategoryToggles(document, new SetRunCategoriesUseCase(state, stores.runCategories, loader), state.runCategories).element
    );
    layerPanel.addSection(
        new DomLabelCategoryToggles(document, new SetLabelCategoriesUseCase(state, stores.labelCategories, loader), state.labelCategories)
            .element
    );
    layerPanel.addSection(
        new DomObjectCategoryToggles(
            document,
            new SetObjectCategoriesUseCase(state, stores.objectCategories, loader),
            state.objectCategories
        ).element
    );
}
