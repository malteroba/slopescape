import { describe, expect, it } from 'vitest';
import { ViewerState } from '@/application/services/viewer-state';
import { ChangeSettingsUseCase } from '@/application/usecases/change-settings-use-case';
import { type Settings, defaultSettings, qualityProfile } from '@/domain/settings/settings';
import { fakeLayerReloads } from '~/fakes/fake-layer-reloads';

function setup(): { useCase: ChangeSettingsUseCase; state: ViewerState; saved: Settings[]; calls: string[] } {
    const state = new ViewerState();
    const saved: Settings[] = [];
    const calls: string[] = [];
    const useCase = new ChangeSettingsUseCase({
        state,
        store: { save: (settings) => void saved.push(settings) },
        loader: {
            reload: async () => void calls.push('reload'),
            reloadLayers: fakeLayerReloads((id) => calls.push(`layer ${id}`)).loader.reloadLayers,
        },
        appearance: { setAppearance: (appearance) => void calls.push(`appearance ${appearance}`) },
        motion: { setMotion: (preference) => void calls.push(`motion ${preference}`) },
        renderer: { setMaxPixelRatio: (ratio) => void calls.push(`pixels ${ratio}`) },
        skiAreaView: { setUnits: (units) => void calls.push(`units ${units}`) },
        skiAreaList: { setUnits: (units) => void calls.push(`list ${units}`) },
        quality: () => qualityProfile(state.settings.quality, false),
    });
    return { useCase, state, saved, calls };
}

describe('ChangeSettingsUseCase (FR-SET-001)', () => {
    it('keeps the changed settings', async () => {
        const { useCase, state, saved } = setup();

        await useCase.execute({ motion: 'reduced' });

        expect(state.settings).toEqual({ ...defaultSettings(), motion: 'reduced' });
        expect(saved).toEqual([state.settings]);
    });

    it.each<[Partial<Settings>, string[]]>([
        [{ appearance: 'dark' }, ['appearance dark']],
        [{ motion: 'reduced' }, ['motion reduced']],
        [{ units: 'imperial' }, ['units imperial', 'list imperial', 'layer labels', 'layer restaurants', 'layer runs']],
        [{ verticalExaggeration: 1.5 }, ['reload']],
        // the renderer asks for it with every frame
        [{ showStats: true }, []],
        [{ quality: 'low' }, ['pixels 1', 'reload']],
        // the region built again has the new units already
        [{ units: 'imperial', verticalExaggeration: 2 }, ['units imperial', 'list imperial', 'reload']],
    ])('applies %j with no more work than needed', async (change, expected) => {
        const { useCase, calls } = setup();

        await useCase.execute(change);

        expect(calls).toEqual(expected);
    });

    it('does nothing when nothing changes', async () => {
        const { useCase, saved, calls } = setup();

        await useCase.execute({ units: 'metric' });

        expect(saved).toEqual([]);
        expect(calls).toEqual([]);
    });
});
