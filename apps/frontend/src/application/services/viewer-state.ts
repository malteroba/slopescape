import type { RegionData } from '@/application/services/region-data';
import type { BBox } from '@/domain/geo';
import { DEFAULT_RUN_CATEGORIES, type RunCategory } from '@/domain/run-category';
import type { TerrainModel } from '@/domain/terrain-model';
import { DEFAULT_TEXTURE_MODE, type TextureMode } from '@/domain/texture-mode';

export interface CurrentTerrain {
    bbox: BBox;
    /** The region's data, shared by layers, surface painter and later features. */
    data: RegionData;
    model: TerrainModel;
    attribution: string;
}

/** In-memory state of the viewer, shared between use cases. */
export class ViewerState {
    private current: CurrentTerrain | undefined;
    private textureAttributions: string[] = [];
    private readonly layerAttributions = new Map<string, string[]>();
    textureMode: TextureMode;
    /** Run categories shown in the lifts and runs layer (FR-FEAT-013). */
    runCategories: ReadonlySet<RunCategory>;

    constructor(textureMode: TextureMode = DEFAULT_TEXTURE_MODE, runCategories: Iterable<RunCategory> = DEFAULT_RUN_CATEGORIES) {
        this.textureMode = textureMode;
        this.runCategories = new Set(runCategories);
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
}
