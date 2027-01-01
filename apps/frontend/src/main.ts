import { DomAppMenu } from '@/adapters/in/ui/dom-app-menu';
import { DomSettingsDialog } from '@/adapters/in/ui/dom-settings-dialog';
import { DomAppearanceView } from '@/adapters/out/dom/dom-appearance-view';
import { DomAttributionView } from '@/adapters/out/dom/dom-attribution-view';
import { DomMotionView } from '@/adapters/out/dom/dom-motion-view';
import { DomStatusView } from '@/adapters/out/dom/dom-status-view';
import { HttpLegalPageRepository } from '@/adapters/out/http/http-legal-page-repository';
import { HttpRenderingStyleRepository } from '@/adapters/out/http/http-rendering-style-repository';
import { FavouriteSkiAreas } from '@/application/services/favourite-ski-areas';
import { ChangeSettingsUseCase } from '@/application/usecases/change-settings-use-case';
import { ShowFoundPlaceUseCase } from '@/application/usecases/show-found-place-use-case';
import { ShowLegalPagesUseCase } from '@/application/usecases/show-legal-pages-use-case';
import { type QualityProfile, qualityProfile } from '@/domain/settings/settings';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/style/rendering-style';
import { version } from '../../../package.json';
import { startLayerPanel } from './layer-panel-composition';
import { byId } from './page-element';
import { createPhoneLayout } from './phone-layout-composition';
import { createRegionLoader } from './region-composition';
import { createScene } from './scene-composition';
import { createSkiAreas } from './ski-area-composition';
import './style.css';
import { createViewerState } from './viewer-state-composition';

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? '';
const style: RenderingStyle = await new HttpRenderingStyleRepository(
    `${import.meta.env.BASE_URL}rendering-style.json`,
    undefined,
    window.renderingStyleResponse
)
    .load()
    .catch((error: unknown) => {
        console.warn('Invalid rendering-style.json, using the default style:', error);
        return DEFAULT_RENDERING_STYLE;
    });
const { state, stores } = createViewerState(style);
/** Touch devices get smaller textures and terrain grids unless set otherwise (NFR-PERF-006, FR-SET-002). */
const isPhone = window.matchMedia('(pointer: coarse)').matches;
const quality = (): QualityProfile => qualityProfile(state.settings.quality, isPhone);
const appearance = new DomAppearanceView(
    document.documentElement,
    window.matchMedia('(prefers-color-scheme: dark)'),
    state.settings.appearance
);
const motion = new DomMotionView(document.documentElement, window.matchMedia('(prefers-reduced-motion: reduce)'), state.settings.motion);
const reducedMotion = (): boolean => motion.reduced;
const { renderer, selectFeature, featureDetails } = createScene({
    style,
    state,
    views: stores.views,
    quality,
    reducedMotion,
    darkSky: () => appearance.dark,
    centreIn: () => phoneLayout.visibleMapArea(),
});
const status = new DomStatusView(byId('status'));
const viewSources = document.createElement('ul');
const attributions = new DomAttributionView(byId('attribution'), viewSources, () => appMenu.openAbout());
const { loader, painter, searchIndex, temperature } = createRegionLoader({
    apiBaseUrl,
    style,
    state,
    views: stores.views,
    renderer,
    status,
    attributions,
    quality,
});
startLayerPanel({ state, stores, painter, loader });
const favourites = new FavouriteSkiAreas(stores.favouriteSkiAreas);
const { searchBox, skiAreaView, skiAreaList, urlSelector } = createSkiAreas({
    apiBaseUrl,
    style,
    state,
    recentSkiAreas: stores.recentSkiAreas,
    favourites,
    lastList: stores.lastList,
    loader,
    status,
    searchIndex,
    showFoundPlace: new ShowFoundPlaceUseCase({ renderer, details: featureDetails, index: searchIndex }),
    reducedMotion,
});
const phoneLayout = createPhoneLayout(() => selectFeature.execute(undefined));
const changeSettings = new ChangeSettingsUseCase({
    state,
    store: stores.settings,
    loader,
    appearance,
    motion,
    renderer,
    skiAreaView,
    skiAreaList,
    temperature,
    quality,
});
const settingsDialog = new DomSettingsDialog(document, changeSettings, state.settings, style.terrain.verticalExaggeration);
const sourceCodeUrl = 'https://github.com/malteroba/slopescape';
// the menu (FR-MENU-001/002/005); the legal pages come from the operator's Markdown on the server (ADR-0034)
const appMenu = new DomAppMenu(byId('menu'), {
    logoUrl: `${import.meta.env.BASE_URL}logo.svg`,
    sourceCodeUrl,
    releasesUrl: `${sourceCodeUrl}/releases`,
    version,
    onExplore: () => void urlSelector.selectList(),
    recentSkiAreas: () => searchBox.recentSkiAreas(),
    favouriteSkiAreas: () => searchBox.favouriteSkiAreas(),
    hasFavourites: () => !favourites.isEmpty,
    isFavourite: (id) => favourites.has(id),
    onSkiArea: (area) => void urlSelector.selectSkiArea(area),
    onSettings: () => settingsDialog.open(),
    sources: document.querySelector<HTMLTemplateElement>('#data-sources')?.content.querySelector('ul'),
    viewSources,
});
appMenu.start();
void new ShowLegalPagesUseCase(new HttpLegalPageRepository(apiBaseUrl), appMenu).execute();
searchBox.start();
void urlSelector.start();
