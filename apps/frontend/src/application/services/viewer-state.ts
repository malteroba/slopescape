import type { RegionData } from '@/application/services/region-data';
import type { BBox } from '@/domain/geo';
import { DEFAULT_LABEL_CATEGORIES, type LabelCategory } from '@/domain/label-category';
import { DEFAULT_OBJECT_CATEGORIES, type ObjectCategory } from '@/domain/object-category';
import { DEFAULT_RUN_CATEGORIES, type RunCategory } from '@/domain/run-category';
import { type Settings, defaultSettings } from '@/domain/settings';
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
    /** Run categories shown in the runs layer (FR-FEAT-013). */
    runCategories: ReadonlySet<RunCategory>;
    /** Label categories shown in the labels layer. */
    labelCategories: ReadonlySet<LabelCategory>;
    /** Categories of objects shown on the terrain (FR-FEAT-006). */
    objectCategories: ReadonlySet<ObjectCategory>;

    constructor(
        textureMode: TextureMode = DEFAULT_TEXTURE_MODE,
        runCategories: Iterable<RunCategory> = DEFAULT_RUN_CATEGORIES,
        labelCategories: Iterable<LabelCategory> = DEFAULT_LABEL_CATEGORIES,
        /** The user's settings for this device (FR-SET-001). */
        public settings: Settings = defaultSettings(),
        objectCategories: Iterable<ObjectCategory> = DEFAULT_OBJECT_CATEGORIES
    ) {
        this.textureMode = textureMode;
        this.runCategories = new Set(runCategories);
        this.labelCategories = new Set(labelCategories);
        this.objectCategories = new Set(objectCategories);
    }

    /** Replaces the terrain; texture and layer attributions of the previous one are dropped. */
    setTerrain(terrain: CurrentTerrain): void {
        this.current = terrain;
        this.textureAttributions = [];
        this.layerAttributions.clear();
    }

    /** No terrain shown any more (start screen); its attributions are dropped. */
    clearTerrain(): void {
        this.current = undefined;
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
