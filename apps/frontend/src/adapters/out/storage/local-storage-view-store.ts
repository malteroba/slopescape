import type { ViewStore } from '@/application/ports/view-store';
import type { BBox, Vec3 } from '@/domain/shared/geo';
import type { ViewState } from '@/domain/view/view-state';

/** `localStorage` key of the last camera view. */
export const VIEW_KEY = 'slopescape.view';

export type ViewStorage = Pick<Storage, 'getItem' | 'setItem'>;

interface SavedView {
    bbox: BBox;
    view: ViewState;
}

/**
 * Keeps the camera view of the last shown region in the browser storage (FR-CAM-007). Only one view is kept; it is
 * restored only for exactly the same bbox, as the camera coordinates are relative to the terrain. Missing, blocked
 * or corrupted storage means there is just nothing to restore.
 */
export class LocalStorageViewStore implements ViewStore {
    constructor(private readonly storage: ViewStorage | undefined) {}

    load(bbox: BBox): ViewState | undefined {
        const saved = this.read();
        return saved && sameBBox(saved.bbox, bbox) ? saved.view : undefined;
    }

    save(bbox: BBox, view: ViewState): void {
        const saved: SavedView = { bbox, view: { cameraPosition: { ...view.cameraPosition }, target: { ...view.target } } };
        try {
            this.storage?.setItem(VIEW_KEY, JSON.stringify(saved));
        } catch {
            // quota exceeded or storage blocked: the view is just not remembered
        }
    }

    private read(): SavedView | undefined {
        try {
            const raw = this.storage?.getItem(VIEW_KEY);
            return raw ? parseSavedView(JSON.parse(raw)) : undefined;
        } catch {
            return undefined;
        }
    }
}

function sameBBox(a: BBox, b: BBox): boolean {
    return a.minLon === b.minLon && a.minLat === b.minLat && a.maxLon === b.maxLon && a.maxLat === b.maxLat;
}

function parseSavedView(value: unknown): SavedView | undefined {
    if (!isRecord(value) || !isRecord(value.bbox) || !isRecord(value.view)) return undefined;
    const { minLon, minLat, maxLon, maxLat } = value.bbox;
    const cameraPosition = parseVec3(value.view.cameraPosition);
    const target = parseVec3(value.view.target);
    if (!isNumber(minLon) || !isNumber(minLat) || !isNumber(maxLon) || !isNumber(maxLat) || !cameraPosition || !target) {
        return undefined;
    }
    return { bbox: { minLon, minLat, maxLon, maxLat }, view: { cameraPosition, target } };
}

function parseVec3(value: unknown): Vec3 | undefined {
    if (!isRecord(value)) return undefined;
    const { x, y, z } = value;
    return isNumber(x) && isNumber(y) && isNumber(z) ? { x, y, z } : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null;
}

function isNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value);
}
