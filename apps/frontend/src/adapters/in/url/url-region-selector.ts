import type { OpenSkiAreaUseCase } from '@/application/usecases/open-ski-area-use-case';
import type { SelectRegionUseCase } from '@/application/usecases/select-region-use-case';
import type { BBox } from '@/domain/geo';
import type { SkiArea } from '@/domain/ski-area';

/** Damüls-Mellau (Vorarlberg), shown when the URL selects nothing. */
export const DEFAULT_REGION: BBox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };

export const SKI_AREA_PARAM = 'skiArea';
export const BBOX_PARAM = 'bbox';
/** `localStorage` key of the last shown ski area (FR-SEARCH-009). */
export const LAST_SKI_AREA_KEY = 'slopescape.lastSkiArea';

export interface UrlRegionSelectorDependencies {
    openSkiArea: Pick<OpenSkiAreaUseCase, 'execute'>;
    selectRegion: Pick<SelectRegionUseCase, 'execute'>;
}

export type BrowserWindow = Pick<Window, 'location' | 'history' | 'addEventListener'>;
export type BrowserStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/**
 * Keeps the shown region in the URL (FR-SEARCH-006): `?skiArea=<id>` opens a ski area, `?bbox=minLon,minLat,maxLon,maxLat`
 * a raw region (development), otherwise the default region is shown. Selections push a history entry, so the
 * browser's back/forward buttons switch between ski areas.
 *
 * The last shown ski area is remembered in the browser storage; opening the app without parameters redirects to it
 * (FR-SEARCH-009). Only on start: navigating back to a parameterless entry still shows the default region.
 */
export class UrlRegionSelector {
    constructor(
        private readonly deps: UrlRegionSelectorDependencies,
        private readonly window: BrowserWindow,
        private readonly storage?: BrowserStorage,
        private readonly defaultRegion: BBox = DEFAULT_REGION
    ) {}

    async start(): Promise<void> {
        this.window.addEventListener('popstate', () => void this.applyUrl());
        const url = new URL(this.window.location.href);
        const lastId = this.readLastSkiArea();
        if (lastId && !url.searchParams.has(SKI_AREA_PARAM) && !url.searchParams.has(BBOX_PARAM)) {
            url.searchParams.set(SKI_AREA_PARAM, lastId);
            this.window.history.replaceState(null, '', url);
            if (await this.openSkiArea(lastId)) return;
            this.forgetLastSkiArea();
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
        return this.openSkiArea(area.id).then(() => undefined);
    }

    private async applyUrl(): Promise<void> {
        const params = new URL(this.window.location.href).searchParams;
        const skiAreaId = params.get(SKI_AREA_PARAM)?.trim();
        if (skiAreaId) {
            await this.openSkiArea(skiAreaId);
            return;
        }
        return this.deps.selectRegion.execute(parseBBoxParam(params.get(BBOX_PARAM)) ?? this.defaultRegion);
    }

    private async openSkiArea(id: string): Promise<boolean> {
        const shown = await this.deps.openSkiArea.execute(id);
        if (shown) this.withStorage((storage) => storage.setItem(LAST_SKI_AREA_KEY, id));
        return shown;
    }

    private readLastSkiArea(): string | undefined {
        return this.withStorage((storage) => storage.getItem(LAST_SKI_AREA_KEY)?.trim()) || undefined;
    }

    private forgetLastSkiArea(): void {
        this.withStorage((storage) => storage.removeItem(LAST_SKI_AREA_KEY));
    }

    /** Storage may be missing or throw (disabled cookies, private mode); the app then just doesn't remember. */
    private withStorage<T>(action: (storage: BrowserStorage) => T): T | undefined {
        if (!this.storage) return undefined;
        try {
            return action(this.storage);
        } catch {
            return undefined;
        }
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
