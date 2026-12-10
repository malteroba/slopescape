import type { AttributionView } from '@/application/ports/attribution-view';
import type { SceneRenderer } from '@/application/ports/scene-renderer';
import type { StatusView } from '@/application/ports/status-view';
import type { TerrainRepository } from '@/application/ports/terrain-repository';
import type { BBox, ElevationGrid, Terrain } from '@/domain/geo';
import type { TerrainModel } from '@/domain/terrain-model';
import type { ViewState } from '@/domain/view-state';

export function rampGrid(bbox: BBox, width = 3, height = 3): ElevationGrid {
    const values = Float32Array.from({ length: width * height }, (_, i) => 1000 + i * 100);
    return { bbox, width, height, values, minElevation: values[0]!, maxElevation: values[values.length - 1]! };
}

export class FakeTerrainRepository implements TerrainRepository {
    readonly requests: { bbox: BBox; maxSize: number | undefined }[] = [];
    failWith: Error | undefined;

    async load(bbox: BBox, maxSize?: number): Promise<Terrain> {
        this.requests.push({ bbox, maxSize });
        if (this.failWith) throw this.failWith;
        return { grid: rampGrid(bbox), source: 'fake', attribution: 'fake attribution' };
    }
}

export class FakeSceneRenderer implements SceneRenderer {
    readonly shown: { model: TerrainModel; view: ViewState }[] = [];
    readonly views: ViewState[] = [];

    showTerrain(model: TerrainModel, view: ViewState): void {
        this.shown.push({ model, view });
    }

    setView(view: ViewState): void {
        this.views.push(view);
    }
}

export class FakeStatusView implements StatusView {
    readonly events: string[] = [];

    showLoading(): void {
        this.events.push('loading');
    }

    showError(message: string): void {
        this.events.push(`error:${message}`);
    }

    hide(): void {
        this.events.push('hidden');
    }
}

export class FakeAttributionView implements AttributionView {
    readonly shown: string[][] = [];

    showAttributions(attributions: string[]): void {
        this.shown.push(attributions);
    }
}
