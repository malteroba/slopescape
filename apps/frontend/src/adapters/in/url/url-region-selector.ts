import type { OpenSkiAreaUseCase } from '@/application/usecases/open-ski-area-use-case';
import type { SelectRegionUseCase } from '@/application/usecases/select-region-use-case';
import type { ShowWelcomeUseCase } from '@/application/usecases/show-welcome-use-case';
import type { BBox } from '@/domain/geo';
import type { SkiArea } from '@/domain/ski-area';

export const SKI_AREA_PARAM = 'skiArea';
export const BBOX_PARAM = 'bbox';

export interface UrlRegionSelectorDependencies {
    openSkiArea: Pick<OpenSkiAreaUseCase, 'execute'>;
    selectRegion: Pick<SelectRegionUseCase, 'execute'>;
    showWelcome: Pick<ShowWelcomeUseCase, 'execute'>;
}

export type BrowserWindow = Pick<Window, 'location' | 'history' | 'addEventListener'>;

/**
 * Keeps the shown region in the URL (FR-SEARCH-006): `?skiArea=<id>` opens a ski area, `?bbox=minLon,minLat,maxLon,maxLat`
 * a raw region (development), otherwise the start screen is shown (FR-SEARCH-012). Selections push a history entry, so the
 * browser's back/forward buttons switch between ski areas.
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
        const bbox = parseBBoxParam(params.get(BBOX_PARAM));
        if (bbox) return this.deps.selectRegion.execute(bbox);
        await this.deps.showWelcome.execute();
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
