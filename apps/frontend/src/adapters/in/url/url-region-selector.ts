import type { RecentSkiAreaStore } from '@/application/ports/recent-ski-area-store';
import type { OpenSkiAreaUseCase } from '@/application/usecases/open-ski-area-use-case';
import type { SelectRegionUseCase } from '@/application/usecases/select-region-use-case';
import type { BBox } from '@/domain/geo';
import type { SkiArea } from '@/domain/ski-area';

/** Damüls-Mellau (Vorarlberg), shown when the URL selects nothing. */
export const DEFAULT_REGION: BBox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };

export const SKI_AREA_PARAM = 'skiArea';
export const BBOX_PARAM = 'bbox';

export interface UrlRegionSelectorDependencies {
    openSkiArea: Pick<OpenSkiAreaUseCase, 'execute'>;
    selectRegion: Pick<SelectRegionUseCase, 'execute'>;
}

export type BrowserWindow = Pick<Window, 'location' | 'history' | 'addEventListener'>;

/**
 * Keeps the shown region in the URL (FR-SEARCH-006): `?skiArea=<id>` opens a ski area, `?bbox=minLon,minLat,maxLon,maxLat`
 * a raw region (development), otherwise the default region is shown. Selections push a history entry, so the
 * browser's back/forward buttons switch between ski areas.
 *
 * Opening the app without parameters redirects to the most recently shown ski area (FR-SEARCH-009; remembered by
 * `OpenSkiAreaUseCase`); one that no longer exists is forgotten. Only on start: navigating back to a parameterless entry still shows the default region.
 */
export class UrlRegionSelector {
    constructor(
        private readonly deps: UrlRegionSelectorDependencies,
        private readonly window: BrowserWindow,
        private readonly recent?: Pick<RecentSkiAreaStore, 'load' | 'remove'>,
        private readonly defaultRegion: BBox = DEFAULT_REGION
    ) {}

    async start(): Promise<void> {
        this.window.addEventListener('popstate', () => void this.applyUrl());
        const url = new URL(this.window.location.href);
        const lastId = this.recent?.load()[0]?.id;
        if (lastId && !url.searchParams.has(SKI_AREA_PARAM) && !url.searchParams.has(BBOX_PARAM)) {
            url.searchParams.set(SKI_AREA_PARAM, lastId);
            this.window.history.replaceState(null, '', url);
            if (await this.deps.openSkiArea.execute(lastId)) return;
            this.recent?.remove(lastId);
            url.searchParams.delete(SKI_AREA_PARAM);
            this.window.history.replaceState(null, '', url);
        }
        return this.applyUrl();
    }

    /** Puts the ski area into the URL and shows it. */
    selectSkiArea(area: SkiArea): Promise<void> {
        const url = new URL(this.window.location.href);
        if (url.searchParams.get(SKI_AREA_PARAM) !== area.id) {
            url.searchParams.delete(BBOX_PARAM);
            url.searchParams.set(SKI_AREA_PARAM, area.id);
            this.window.history.pushState(null, '', url);
        }
        return this.deps.openSkiArea.execute(area.id).then(() => undefined);
    }

    private async applyUrl(): Promise<void> {
        const params = new URL(this.window.location.href).searchParams;
        const skiAreaId = params.get(SKI_AREA_PARAM)?.trim();
        if (skiAreaId) {
            await this.deps.openSkiArea.execute(skiAreaId);
            return;
        }
        return this.deps.selectRegion.execute(parseBBoxParam(params.get(BBOX_PARAM)) ?? this.defaultRegion);
    }
}

/** Parses `minLon,minLat,maxLon,maxLat`; `undefined` for missing or malformed values. */
export function parseBBoxParam(value: string | null): BBox | undefined {
    const parts = value?.split(',').map((part) => (part.trim() === '' ? NaN : Number(part)));
    if (parts?.length !== 4 || !parts.every(Number.isFinite)) return undefined;
    const [minLon, minLat, maxLon, maxLat] = parts as [number, number, number, number];
    if (minLon >= maxLon || minLat >= maxLat) return undefined;
    return { minLon, minLat, maxLon, maxLat };
}
