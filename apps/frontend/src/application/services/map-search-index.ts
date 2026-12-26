import type { LayerGeometryBuilder } from '@/application/ports/layer-geometry-builder';
import type { MapLayer } from '@/application/ports/map-layer';
import type { CurrentTerrain, ViewerState } from '@/application/services/viewer-state';
import { type MapSearchEntry, mapSearchEntries } from '@/domain/map-search/map-search';
import type { UnitSystem } from '@/domain/shared/units';

export interface MapSearchIndexDependencies {
    state: Pick<ViewerState, 'terrain' | 'settings'>;
    geometry: LayerGeometryBuilder;
    /** What can be found (`searchLayers`). */
    layers: readonly MapLayer[];
}

interface Index {
    /** What it was built for; built anew once one of them is another. */
    terrain: CurrentTerrain;
    units: UnitSystem;
    entries: MapSearchEntry[];
    controller: AbortController;
}

/**
 * What the search finds in the shown region (FR-SEARCH-021), built when it is first asked for. It grows layer by layer, so
 * slow data does not hold up the rest; a layer that fails is left out (the map reports it).
 */
export class MapSearchIndex {
    private index: Index | undefined;
    private onGrow: (() => void) | undefined;

    constructor(private readonly deps: MapSearchIndexDependencies) {}

    /** The entries that are ready; `onGrow` is called when more are, instead of the listener given before. */
    entries(onGrow?: () => void): readonly MapSearchEntry[] {
        this.onGrow = onGrow;
        const { terrain, settings } = this.deps.state;
        if (this.index?.terrain !== terrain || this.index?.units !== settings.units) {
            this.index?.controller.abort();
            this.index = terrain && { terrain, units: settings.units, entries: [], controller: new AbortController() };
            if (this.index) for (const layer of this.deps.layers) void this.add(layer, this.index);
        }
        return this.index?.entries ?? [];
    }

    private async add(layer: MapLayer, index: Index): Promise<void> {
        const { signal } = index.controller;
        try {
            const loaded = await layer.load(index.terrain.data);
            if (!loaded || signal.aborted) return;
            const geometry = await this.deps.geometry.build(loaded.build, index.terrain.model, { signal });
            if (signal.aborted) return;
            index.entries = [...index.entries, ...mapSearchEntries(geometry)];
        } catch {
            return;
        }
        // the region may have been left meanwhile
        if (this.deps.state.terrain === index.terrain) this.onGrow?.();
    }
}
