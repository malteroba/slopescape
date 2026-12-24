import type { BBox } from '@/domain/shared/geo';
import type { ViewState } from '@/domain/view/view-state';

/** Remembers the camera view of the last shown region across reloads (FR-CAM-007). */
export interface ViewStore {
    /** The saved view if it belongs to exactly this region. */
    load(bbox: BBox): ViewState | undefined;
    /** Replaces the saved view. */
    save(bbox: BBox, view: ViewState): void;
}
