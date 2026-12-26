import { describe, expect, it } from 'vitest';
import { ShowFoundPlaceUseCase } from '@/application/usecases/show-found-place-use-case';
import type { FeatureInfo, FeatureTarget } from '@/domain/feature-info/feature-info';
import { type MapSearchEntry, mapSearchEntries } from '@/domain/map-search/map-search';
import { FakeSceneRenderer } from '~/fakes/fake-ports';

const position = { x: 0, y: 0, z: 0 };
const info: FeatureInfo = { kind: 'run', icon: 'run', title: 'Run 5', subtitle: '', category: 'Run', colors: [], facts: [] };
const target: FeatureTarget = {
    id: 'run-0-0',
    info,
    lines: [],
    lineColors: [],
    pickLines: [],
    pickHalfWidthM: 0,
    track: [
        { position, distanceM: 0 },
        { position, distanceM: 400 },
    ],
};
const [run, peak] = mapSearchEntries({
    targets: [target],
    labels: [{ id: 'p', kind: 'peak', title: 'Valluga', position, priority: 0 }],
}) as [MapSearchEntry, MapSearchEntry];

describe('ShowFoundPlaceUseCase (FR-SEARCH-023)', () => {
    it('shows a run on the map with its details, a peak without', () => {
        const renderer = new FakeSceneRenderer();
        const panel: string[] = [];
        const useCase = new ShowFoundPlaceUseCase({
            renderer,
            details: { show: (shown, distanceM) => panel.push(`${shown.title} at ${distanceM}`), hide: () => panel.push('hidden') },
            index: { entries: () => [run, peak] },
        });

        useCase.execute(run);
        useCase.execute(peak);

        expect(renderer.foundPlaces).toEqual([
            { found: run.found, others: [target] },
            { found: peak.found, others: [target] },
        ]);
        expect(panel).toEqual(['Run 5 at 200', 'hidden']);
    });
});
