import type { TerrainModel } from '@/domain/terrain-model';
import type { ViewState } from '@/domain/view-state';

interface CurrentTerrain {
    model: TerrainModel;
    initialView: ViewState;
}

/** In-memory state of the viewer, shared between use cases. */
export class ViewerState {
    private current: CurrentTerrain | undefined;

    setTerrain(model: TerrainModel, initialView: ViewState): void {
        this.current = { model, initialView };
    }

    get initialView(): ViewState | undefined {
        return this.current?.initialView;
    }
}
