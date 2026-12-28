import { DomSkiAreaDetails } from '@/adapters/in/ui/dom-ski-area-details';
import { DomSkiAreaList } from '@/adapters/in/ui/dom-ski-area-list';
import { DomSkiAreaMapPanel } from '@/adapters/in/ui/dom-ski-area-map-panel';
import { DomSkiAreaSearchBox } from '@/adapters/in/ui/dom-ski-area-search-box';
import { MEDIA_QUERIES } from '@/adapters/in/ui/media-queries';
import { UrlRegionSelector } from '@/adapters/in/url/url-region-selector';
import { DomSkiAreaView } from '@/adapters/out/dom/dom-ski-area-view';
import { DomSnowReliabilityPanel } from '@/adapters/out/dom/dom-snow-reliability-panel';
import { DomWeatherPanel } from '@/adapters/out/dom/dom-weather-panel';
import { DomFavouriteStar } from '@/adapters/out/dom/favourite-button';
import { HttpBaseMap } from '@/adapters/out/http/http-base-map';
import { HttpCountryBorders } from '@/adapters/out/http/http-country-borders';
import { HttpSkiAreaCatalog } from '@/adapters/out/http/http-ski-area-catalog';
import { HttpSnowSeasonRepository } from '@/adapters/out/http/http-snow-season-repository';
import { HttpWeatherRepository } from '@/adapters/out/http/http-weather-repository';
import { UrlSkiAreaListStore } from '@/adapters/out/url/url-ski-area-list-store';
import type { RecentSkiAreaStore } from '@/application/ports/recent-ski-area-store';
import type { SkiAreaListStore } from '@/application/ports/ski-area-list-store';
import type { StatusView } from '@/application/ports/status-view';
import type { FavouriteSkiAreas } from '@/application/services/favourite-ski-areas';
import type { MapSearchIndex } from '@/application/services/map-search-index';
import type { RegionLoader } from '@/application/services/region-loader';
import type { ViewerState } from '@/application/services/viewer-state';
import { GetSnowDepthUseCase } from '@/application/usecases/get-snow-depth-use-case';
import { GetSnowSeasonUseCase } from '@/application/usecases/get-snow-season-use-case';
import { GetWeatherForecastUseCase } from '@/application/usecases/get-weather-forecast-use-case';
import { ListRecentSkiAreasUseCase } from '@/application/usecases/list-recent-ski-areas-use-case';
import { OpenSkiAreaUseCase } from '@/application/usecases/open-ski-area-use-case';
import { SearchMapUseCase } from '@/application/usecases/search-map-use-case';
import { SearchSkiAreasUseCase } from '@/application/usecases/search-ski-areas-use-case';
import { SelectRegionUseCase } from '@/application/usecases/select-region-use-case';
import type { ShowFoundPlaceUseCase } from '@/application/usecases/show-found-place-use-case';
import { ShowSkiAreaListUseCase } from '@/application/usecases/show-ski-area-list-use-case';
import type { RenderingStyle } from '@/domain/style/rendering-style';
import countryBordersUrl from './assets/country-borders.json?url';
import { byId } from './page-element';

export interface SkiAreaOptions {
    apiBaseUrl: string;
    style: RenderingStyle;
    state: ViewerState;
    recentSkiAreas: RecentSkiAreaStore;
    favourites: FavouriteSkiAreas;
    /** The last used filters of the list (FR-SEARCH-018). */
    lastList: SkiAreaListStore;
    loader: RegionLoader;
    status: StatusView;
    /** What the search finds in the shown region, and how it is shown (FR-SEARCH-021). */
    searchIndex: MapSearchIndex;
    showFoundPlace: ShowFoundPlaceUseCase;
    reducedMotion: () => boolean;
}

export interface SkiAreaComponents {
    searchBox: DomSkiAreaSearchBox;
    skiAreaView: DomSkiAreaView;
    skiAreaList: DomSkiAreaList;
    urlSelector: UrlRegionSelector;
}

/** Finding, choosing and describing ski areas: search, list and map, card, and the URL that selects one. */
export function createSkiAreas({
    apiBaseUrl,
    style,
    state,
    recentSkiAreas,
    favourites,
    lastList,
    loader,
    status,
    searchIndex,
    showFoundPlace,
    reducedMotion,
}: SkiAreaOptions): SkiAreaComponents {
    const catalog = new HttpSkiAreaCatalog(apiBaseUrl);
    const listRecentSkiAreas = new ListRecentSkiAreasUseCase(recentSkiAreas);
    const searchBox = new DomSkiAreaSearchBox(
        byId('search'),
        new SearchSkiAreasUseCase(catalog),
        (area) => void urlSelector.selectSkiArea(area),
        {
            recent: listRecentSkiAreas,
            favourites,
            map: { search: new SearchMapUseCase(searchIndex), onSelect: (entry) => showFoundPlace.execute(entry) },
        }
    );
    const weather = new HttpWeatherRepository(apiBaseUrl);
    const getForecast = new GetWeatherForecastUseCase(weather);
    const getSnowDepth = new GetSnowDepthUseCase(weather);
    /** One for each card, as an element can only be in one place. */
    const weatherPanel = (): DomWeatherPanel =>
        new DomWeatherPanel(document, {
            units: state.settings.units,
            loadForecast: (id) => getForecast.execute(id),
            loadSnowDepth: (id) => getSnowDepth.execute(id),
        });
    const getSnowSeason = new GetSnowSeasonUseCase(new HttpSnowSeasonRepository(apiBaseUrl));
    const snowPanel = (): DomSnowReliabilityPanel =>
        new DomSnowReliabilityPanel(document, { units: state.settings.units, loadSeason: (id) => getSnowSeason.execute(id) });
    const skiAreaView = new DomSkiAreaView(
        {
            searchBox,
            card: byId('ski-area-info'),
            page: document,
            colors: style.runs.colors,
            snow: snowPanel(),
            weather: weatherPanel(),
            favourite: new DomFavouriteStar(document, favourites),
        },
        state.settings.units
    );
    const listStore = new UrlSkiAreaListStore(window);
    /** The map of ski areas has room for its details beside it on wide touch screens too. */
    const compactListLayout = window.matchMedia(MEDIA_QUERIES['list-compact']);
    const wideListLayout = window.matchMedia(MEDIA_QUERIES['list-wide']);
    const listElement = byId('ski-area-list');
    const skiAreaDetails = new DomSkiAreaDetails(document, {
        colors: style.runs.colors,
        units: state.settings.units,
        wideLayout: wideListLayout,
        compactLayout: compactListLayout,
        root: listElement,
        onOpen: (area) => skiAreaList.open(area),
        snow: snowPanel(),
        weather: weatherPanel(),
        favourite: new DomFavouriteStar(document, favourites),
    });
    const skiAreaMap = new DomSkiAreaMapPanel(document, {
        details: skiAreaDetails,
        // the map library is only loaded for the map (ADR-0039)
        createMap: async (container, onSelect) => {
            const [{ DomSkiAreaMap }, tileUrl] = await Promise.all([
                import('@/adapters/in/ui/dom-ski-area-map'),
                new HttpBaseMap(apiBaseUrl).tileUrl(),
            ]);
            return new DomSkiAreaMap(container, {
                tileUrl,
                borders: new HttpCountryBorders(countryBordersUrl).load(),
                reducedMotion,
                onSelect,
            });
        },
    });
    const skiAreaList = new DomSkiAreaList(listElement, {
        map: skiAreaMap,
        details: skiAreaDetails,
        favourites,
        colors: style.runs.colors,
        units: state.settings.units,
        wideLayout: wideListLayout,
        compactLayout: compactListLayout,
        onOpen: (area) => void urlSelector.selectSkiArea(area),
        onQueryChange: (query) => {
            listStore.save(query);
            lastList.save(query);
        },
    });
    const urlSelector = new UrlRegionSelector(
        {
            openSkiArea: new OpenSkiAreaUseCase({
                catalog,
                loader,
                skiAreaView,
                status,
                recent: recentSkiAreas,
                skiAreaList,
                state,
            }),
            selectRegion: new SelectRegionUseCase(loader, skiAreaView, skiAreaList),
            showSkiAreaList: new ShowSkiAreaListUseCase({ loader, skiAreaView, skiAreaList, status, catalog, store: listStore }),
            lastList,
            recentSkiAreas: listRecentSkiAreas,
        },
        window
    );
    return { searchBox, skiAreaView, skiAreaList, urlSelector };
}
