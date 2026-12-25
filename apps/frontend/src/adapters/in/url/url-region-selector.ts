import { LIST_PARAMS, LIST_VIEW, VIEW_PARAM, writeListQuery } from '@/adapters/out/url/url-ski-area-list-store';
import type { SkiAreaListStore } from '@/application/ports/ski-area-list-store';
import type { OpenSkiAreaUseCase } from '@/application/usecases/open-ski-area-use-case';
import type { SelectRegionUseCase } from '@/application/usecases/select-region-use-case';
import type { ShowSkiAreaListUseCase } from '@/application/usecases/show-ski-area-list-use-case';
import type { ShowWelcomeUseCase } from '@/application/usecases/show-welcome-use-case';
import type { BBox } from '@/domain/shared/geo';
import type { SkiArea } from '@/domain/ski-areas/ski-area';

export const SKI_AREA_PARAM = 'skiArea';
export const BBOX_PARAM = 'bbox';

export interface UrlRegionSelectorDependencies {
    openSkiArea: Pick<OpenSkiAreaUseCase, 'execute'>;
    selectRegion: Pick<SelectRegionUseCase, 'execute'>;
    showWelcome: Pick<ShowWelcomeUseCase, 'execute'>;
    showSkiAreaList: Pick<ShowSkiAreaListUseCase, 'execute'>;
    /** The last used filters of the list. */
    lastList: Pick<SkiAreaListStore, 'load'>;
}

export type BrowserWindow = Pick<Window, 'location' | 'history' | 'addEventListener'>;

/**
 * Keeps the shown region in the URL (FR-SEARCH-006): `?skiArea=<id>` opens a ski area, `?bbox=minLon,minLat,maxLon,maxLat`
 * a raw region (development), `?view=ski-areas` the list of ski areas (FR-SEARCH-015), otherwise the start screen is shown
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
        url.searchParams.set(VIEW_PARAM, LIST_VIEW);
        writeListQuery(url.searchParams, this.deps.lastList.load());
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
        await this.deps.showWelcome.execute();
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
