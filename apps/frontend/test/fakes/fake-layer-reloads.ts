import type { MapLayer } from '@/application/ports/map-layer';
import type { RegionLoader } from '@/application/services/region-loader';
import { FakeMapLayer } from './fake-ports';

const LAYERS: readonly MapLayer[] = [
    new FakeMapLayer('lifts'),
    Object.assign(new FakeMapLayer('labels'), { dependsOn: ['label-categories', 'units'] as const }),
    Object.assign(new FakeMapLayer('restaurants'), { dependsOn: ['label-categories', 'units'] as const }),
    Object.assign(new FakeMapLayer('forest'), { objectCategory: 'forests' as const }),
    Object.assign(new FakeMapLayer('trees'), { objectCategory: 'forests' as const }),
    Object.assign(new FakeMapLayer('rocks'), { objectCategory: 'rocks' as const }),
    Object.assign(new FakeMapLayer('runs'), { dependsOn: ['run-categories', 'units'] as const }),
];

/** A loader with some layers of each kind that only records which of them it is to load again. */
export function fakeLayerReloads(onReload: (id: string) => void = () => undefined): {
    loader: Pick<RegionLoader, 'reloadLayers'>;
    reloaded: string[];
} {
    const reloaded: string[] = [];
    const reloadLayers = async (isAffected: (layer: MapLayer) => boolean): Promise<void> => {
        for (const { id } of LAYERS.filter(isAffected)) {
            reloaded.push(id);
            onReload(id);
        }
    };
    return { loader: { reloadLayers }, reloaded };
}
