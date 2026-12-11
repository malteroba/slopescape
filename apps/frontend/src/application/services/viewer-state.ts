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
    private textureAttributions: string[] = [];
    private readonly layerAttributions = new Map<string, string[]>();
    textureMode: TextureMode;

    constructor(textureMode: TextureMode = DEFAULT_TEXTURE_MODE) {
        this.textureMode = textureMode;
    }

    /** Replaces the terrain; texture and layer attributions of the previous one are dropped. */
    setTerrain(terrain: CurrentTerrain): void {
        this.current = terrain;
        this.textureAttributions = [];
        this.layerAttributions.clear();
    }

    setTextureAttributions(attributions: string[]): void {
        this.textureAttributions = attributions;
    }

    setLayerAttributions(layerId: string, attributions: string[]): void {
        this.layerAttributions.set(layerId, attributions);
    }

    /** Attributions of everything currently shown, without duplicates. */
    get attributions(): string[] {
        if (!this.current) return [];
        return [...new Set([this.current.attribution, ...this.textureAttributions, ...[...this.layerAttributions.values()].flat()])];
    }

    get terrain(): CurrentTerrain | undefined {
        return this.current;
    }

    get initialView(): ViewState | undefined {
        return this.current?.initialView;
    }
}
