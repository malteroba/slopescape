import type { RegionData } from '@/application/services/region-data';
import { type Attributions, NO_ATTRIBUTIONS, mergeAttributions } from '@/domain/legal/attributions';
import { DEFAULT_LABEL_CATEGORIES, type LabelCategory } from '@/domain/map-data/label-category';
import { DEFAULT_OBJECT_CATEGORIES, type ObjectCategory } from '@/domain/settings/object-category';
import { type Settings, defaultSettings } from '@/domain/settings/settings';
import { DEFAULT_TEXTURE_MODE, type TextureMode } from '@/domain/settings/texture-mode';
import type { BBox } from '@/domain/shared/geo';
import { DEFAULT_RUN_CATEGORIES, type RunCategory } from '@/domain/ski/run-category';
import type { TerrainModel } from '@/domain/terrain/terrain-model';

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
    private textureAttributions = NO_ATTRIBUTIONS;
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
        this.textureAttributions = NO_ATTRIBUTIONS;
        this.layerAttributions.clear();
    }

    /** No terrain shown any more (list of ski areas); its attributions are dropped. */
    clearTerrain(): void {
        this.current = undefined;
        this.textureAttributions = NO_ATTRIBUTIONS;
        this.layerAttributions.clear();
    }

    setTextureAttributions(attributions: Attributions): void {
        this.textureAttributions = attributions;
    }

    setLayerAttributions(layerId: string, attributions: string[]): void {
        this.layerAttributions.set(layerId, attributions);
    }

    /**
     * Attributions of everything currently shown. The layers come from OpenStreetMap data, which asks for the credit on
     * the map; the terms of the elevation sources (Copernicus, Mapterhorn) name no place.
     */
    get attributions(): Attributions {
        if (!this.current) return NO_ATTRIBUTIONS;
        const layers = [...this.layerAttributions.values()].flat();
        return mergeAttributions([
            { onMap: [], about: [this.current.attribution] },
            this.textureAttributions,
            { onMap: layers, about: [] },
        ]);
    }

    get terrain(): CurrentTerrain | undefined {
        return this.current;
    }
}
