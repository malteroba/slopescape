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
    private featureAttributions: string[] = [];
    textureMode: TextureMode;

    constructor(textureMode: TextureMode = DEFAULT_TEXTURE_MODE) {
        this.textureMode = textureMode;
    }

    /** Replaces the terrain; texture and feature attributions of the previous one are dropped. */
    setTerrain(terrain: CurrentTerrain): void {
        this.current = terrain;
        this.textureAttributions = [];
        this.featureAttributions = [];
    }

    setTextureAttributions(attributions: string[]): void {
        this.textureAttributions = attributions;
    }

    setFeatureAttributions(attributions: string[]): void {
        this.featureAttributions = attributions;
    }

    /** Attributions of everything currently shown, without duplicates. */
    get attributions(): string[] {
        if (!this.current) return [];
        return [...new Set([this.current.attribution, ...this.textureAttributions, ...this.featureAttributions])];
    }

    get terrain(): CurrentTerrain | undefined {
        return this.current;
    }

    get initialView(): ViewState | undefined {
        return this.current?.initialView;
    }
}
