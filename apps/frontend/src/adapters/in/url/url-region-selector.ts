import { LIST_PARAMS, LIST_VIEW, VIEW_PARAM, writeListQuery } from '@/adapters/out/url/url-ski-area-list-store';
import type { SkiAreaListStore } from '@/application/ports/ski-area-list-store';
import type { ListRecentSkiAreasUseCase } from '@/application/usecases/list-recent-ski-areas-use-case';
import type { OpenSkiAreaUseCase } from '@/application/usecases/open-ski-area-use-case';
import type { SelectRegionUseCase } from '@/application/usecases/select-region-use-case';
import type { ShowSkiAreaListUseCase } from '@/application/usecases/show-ski-area-list-use-case';
import type { BBox } from '@/domain/shared/geo';
import type { SkiArea } from '@/domain/ski-areas/ski-area';
import type { SkiAreaListQuery } from '@/domain/ski-areas/ski-area-list';

export const SKI_AREA_PARAM = 'skiArea';
export const BBOX_PARAM = 'bbox';

export interface UrlRegionSelectorDependencies {
    openSkiArea: Pick<OpenSkiAreaUseCase, 'execute'>;
    selectRegion: Pick<SelectRegionUseCase, 'execute'>;
    showSkiAreaList: Pick<ShowSkiAreaListUseCase, 'execute'>;
    /** The last used filters of the list. */
    lastList: Pick<SkiAreaListStore, 'load'>;
    /** Most recent first; the start page leads to the first one. */
    recentSkiAreas: Pick<ListRecentSkiAreasUseCase, 'execute'>;
}

export type BrowserWindow = Pick<Window, 'location' | 'history' | 'addEventListener'>;

/**
 * Keeps the shown region in the URL (FR-SEARCH-006): `?skiArea=<id>` opens a ski area, `?bbox=minLon,minLat,maxLon,maxLat`
 * a raw region (development), `?view=ski-areas` the list of ski areas (FR-SEARCH-015); any other URL is redirected
 * (FR-SEARCH-012). Selections push a history entry, so the browser's back/forward buttons switch between ski areas and
 * return to the list as it was filtered.
 */
export class UrlRegionSelector {
    constructor(
        private readonly deps: UrlRegionSelectorDependencies,
        private readonly window: BrowserWindow
    ) {}

    async start(): Promise<void> {
        this.window.addEventListener('popstate', () => void this.applyUrl());
        return this.applyUrl();
    }

    /** Puts the ski area into the URL and shows it. */
    selectSkiArea(area: Pick<SkiArea, 'id'>): Promise<void> {
        const url = new URL(this.window.location.href);
        if (url.searchParams.get(SKI_AREA_PARAM) !== area.id) {
            for (const param of [BBOX_PARAM, VIEW_PARAM, ...LIST_PARAMS]) url.searchParams.delete(param);
            url.searchParams.set(SKI_AREA_PARAM, area.id);
            this.window.history.pushState(null, '', url);
        }
        return this.deps.openSkiArea.execute(area.id).then(() => undefined);
    }

    /** Puts the list of ski areas with the last used filters (FR-SEARCH-018) into the URL and shows it; does nothing while it shows. */
    async selectList(): Promise<void> {
        const url = new URL(this.window.location.href);
        if (isListUrl(url)) return;
        for (const param of [SKI_AREA_PARAM, BBOX_PARAM]) url.searchParams.delete(param);
        this.putList(url, this.deps.lastList.load());
        this.window.history.pushState(null, '', url);
        return this.deps.showSkiAreaList.execute();
    }

    private async applyUrl(): Promise<void> {
        const url = new URL(this.window.location.href);
        const params = url.searchParams;
        const skiAreaId = params.get(SKI_AREA_PARAM)?.trim();
        if (skiAreaId) {
            await this.deps.openSkiArea.execute(skiAreaId);
            return;
        }
        const bbox = parseBBoxParam(params.get(BBOX_PARAM));
        if (bbox) return this.deps.selectRegion.execute(bbox);
        if (isListUrl(url)) return this.deps.showSkiAreaList.execute();
        await this.redirect();
    }

    /**
     * There is no start page (FR-SEARCH-012): returning visitors get the ski area they viewed last, new ones the map of ski
     * areas. The redirect replaces the history entry, so going back does not end up in it again.
     */
    private async redirect(): Promise<void> {
        const url = new URL(this.window.location.href);
        url.searchParams.delete(BBOX_PARAM);
        const last = this.deps.recentSkiAreas.execute()[0];
        if (!last) {
            url.searchParams.delete(SKI_AREA_PARAM);
            this.putList(url, { ...this.deps.lastList.load(), tab: 'map' });
            this.window.history.replaceState(null, '', url);
            return this.deps.showSkiAreaList.execute();
        }
        for (const param of [VIEW_PARAM, ...LIST_PARAMS]) url.searchParams.delete(param);
        url.searchParams.set(SKI_AREA_PARAM, last.id);
        this.window.history.replaceState(null, '', url);
        if (await this.deps.openSkiArea.execute(last.id)) return;
        // it has left the catalog and was forgotten: on to the one before, unless something else was chosen meanwhile
        const isForgotten = this.deps.recentSkiAreas.execute().every((area) => area.id !== last.id);
        if (isForgotten && this.window.location.href === url.href) await this.redirect();
    }

    private putList(url: URL, query: SkiAreaListQuery): void {
        url.searchParams.set(VIEW_PARAM, LIST_VIEW);
        writeListQuery(url.searchParams, query);
    }
}

/** A ski area or region in the URL wins over the list. */
const isListUrl = ({ searchParams }: URL): boolean =>
    searchParams.get(VIEW_PARAM) === LIST_VIEW &&
    !searchParams.get(SKI_AREA_PARAM)?.trim() &&
    !parseBBoxParam(searchParams.get(BBOX_PARAM));

/** Parses `minLon,minLat,maxLon,maxLat`; `undefined` for missing or malformed values. */
export function parseBBoxParam(value: string | null): BBox | undefined {
    const parts = value?.split(',').map((part) => (part.trim() === '' ? NaN : Number(part)));
    if (parts?.length !== 4 || !parts.every(Number.isFinite)) return undefined;
    const [minLon, minLat, maxLon, maxLat] = parts as [number, number, number, number];
    if (minLon >= maxLon || minLat >= maxLat) return undefined;
    return { minLon, minLat, maxLon, maxLat };
}
