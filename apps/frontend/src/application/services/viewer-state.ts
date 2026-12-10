import type { BBox } from '@/domain/geo';
import type { TerrainModel } from '@/domain/terrain-model';
import { DEFAULT_TEXTURE_MODE, type TextureMode } from '@/domain/texture-mode';
import type { ViewState } from '@/domain/view-state';

export interface CurrentTerrain {
    bbox: BBox;
    model: TerrainModel;
    initialView: ViewState;
    attribution: string;
}

/** In-memory state of the viewer, shared between use cases. */
export class ViewerState {
    private current: CurrentTerrain | undefined;
    textureMode: TextureMode;

    constructor(textureMode: TextureMode = DEFAULT_TEXTURE_MODE) {
        this.textureMode = textureMode;
    }

    setTerrain(terrain: CurrentTerrain): void {
        this.current = terrain;
    }

    get terrain(): CurrentTerrain | undefined {
        return this.current;
    }

    get initialView(): ViewState | undefined {
        return this.current?.initialView;
    }
}
