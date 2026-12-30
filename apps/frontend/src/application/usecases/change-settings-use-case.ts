import type { AppearanceView } from '@/application/ports/appearance-view';
import type { MotionView } from '@/application/ports/motion-view';
import type { SceneRenderer } from '@/application/ports/scene-renderer';
import type { SettingsStore } from '@/application/ports/settings-store';
import type { SkiAreaListView } from '@/application/ports/ski-area-list-view';
import type { SkiAreaView } from '@/application/ports/ski-area-view';
import type { RegionLoader } from '@/application/services/region-loader';
import type { TemperatureLayer } from '@/application/services/temperature-layer';
import type { ViewerState } from '@/application/services/viewer-state';
import type { QualityProfile, Settings } from '@/domain/settings/settings';

export interface ChangeSettingsDependencies {
    state: ViewerState;
    store: Pick<SettingsStore, 'save'>;
    loader: Pick<RegionLoader, 'reload' | 'reloadLayers'>;
    appearance: AppearanceView;
    motion: MotionView;
    renderer: Pick<SceneRenderer, 'setMaxPixelRatio'>;
    skiAreaView: Pick<SkiAreaView, 'setUnits'>;
    skiAreaList?: Pick<SkiAreaListView, 'setUnits'>;
    temperature?: Pick<TemperatureLayer, 'update'>;
    /** The profile of the current settings on this device. */
    quality: () => QualityProfile;
}

/**
 * Changes some of the settings, keeps them and applies them at once to what is shown (FR-SET-001): another quality or
 * exaggeration builds the region again, other units only the layers with texts.
 */
export class ChangeSettingsUseCase {
    constructor(private readonly deps: ChangeSettingsDependencies) {}

    async execute(change: Partial<Settings>): Promise<void> {
        const { state, store, loader, appearance, motion, renderer, skiAreaView } = this.deps;
        const before = state.settings;
        const next = { ...before, ...change };
        const changed = (key: keyof Settings): boolean => next[key] !== before[key];
        if (!(Object.keys(next) as (keyof Settings)[]).some(changed)) return;
        state.settings = next;
        store.save(next);
        if (changed('appearance')) appearance.setAppearance(next.appearance);
        if (changed('motion')) motion.setMotion(next.motion);
        if (changed('units')) {
            skiAreaView.setUnits(next.units);
            this.deps.skiAreaList?.setUnits(next.units);
            void this.deps.temperature?.update();
        }
        if (changed('quality')) renderer.setMaxPixelRatio(this.deps.quality().maxPixelRatio);
        if (changed('quality') || changed('verticalExaggeration')) await loader.reload();
        else if (changed('units')) await loader.reloadLayers(({ dependsOn }) => dependsOn?.includes('units') ?? false);
    }
}
