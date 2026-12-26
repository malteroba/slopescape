import { LocalStorageFavouriteSkiAreaStore } from '@/adapters/out/storage/local-storage-favourite-ski-area-store';
import { LocalStorageRecentSkiAreaStore } from '@/adapters/out/storage/local-storage-recent-ski-area-store';
import { LocalStorageSettingsStore } from '@/adapters/out/storage/local-storage-settings-store';
import { LocalStorageSkiAreaListStore } from '@/adapters/out/storage/local-storage-ski-area-list-store';
import { LocalStorageViewStore } from '@/adapters/out/storage/local-storage-view-store';
import { UrlLabelCategoryStore } from '@/adapters/out/url/url-label-category-store';
import { UrlObjectCategoryStore } from '@/adapters/out/url/url-object-category-store';
import { UrlRunCategoryStore } from '@/adapters/out/url/url-run-category-store';
import { UrlTextureModeStore } from '@/adapters/out/url/url-texture-mode-store';
import { ViewerState } from '@/application/services/viewer-state';
import { defaultSettings } from '@/domain/settings/settings';
import type { RenderingStyle } from '@/domain/style/rendering-style';

/** `window.localStorage` itself throws when storage is blocked. */
function browserStorage(): Storage | undefined {
    try {
        return window.localStorage;
    } catch {
        return undefined;
    }
}

/** What the viewer keeps in the URL and the browser's storage. */
export interface ViewerStores {
    views: LocalStorageViewStore;
    recentSkiAreas: LocalStorageRecentSkiAreaStore;
    favouriteSkiAreas: LocalStorageFavouriteSkiAreaStore;
    lastList: LocalStorageSkiAreaListStore;
    textureModes: UrlTextureModeStore;
    runCategories: UrlRunCategoryStore;
    labelCategories: UrlLabelCategoryStore;
    objectCategories: UrlObjectCategoryStore;
    settings: LocalStorageSettingsStore;
}

/** The state of the viewer as the URL and the last visit left it, with the stores that keep it. */
export function createViewerState(style: RenderingStyle): { state: ViewerState; stores: ViewerStores } {
    const storage = browserStorage();
    const views = new LocalStorageViewStore(storage);
    const recentSkiAreas = new LocalStorageRecentSkiAreaStore(storage);
    const favouriteSkiAreas = new LocalStorageFavouriteSkiAreaStore(storage, window);
    const lastList = new LocalStorageSkiAreaListStore(storage);
    const textureModes = new UrlTextureModeStore(window);
    const runCategories = new UrlRunCategoryStore(window);
    const labelCategories = new UrlLabelCategoryStore(window);
    const objectCategories = new UrlObjectCategoryStore(window);
    const settings = new LocalStorageSettingsStore(storage, defaultSettings(style.terrain.verticalExaggeration));
    const state = new ViewerState(
        textureModes.load(),
        runCategories.load(),
        labelCategories.load(),
        settings.load(),
        objectCategories.load()
    );
    // `?stats` switches the stats panel on like the setting does (FR-SET-007), e.g. by a link to measure on a phone
    if (new URLSearchParams(window.location.search).has('stats')) {
        state.settings = { ...state.settings, showStats: true };
        settings.save(state.settings);
    }
    return {
        state,
        stores: {
            views,
            recentSkiAreas,
            favouriteSkiAreas,
            lastList,
            textureModes,
            runCategories,
            labelCategories,
            objectCategories,
            settings,
        },
    };
}
