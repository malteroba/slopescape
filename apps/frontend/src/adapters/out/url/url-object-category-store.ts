import { UrlCategoryStore } from '@/adapters/out/url/url-category-store';
import type { UrlWindow } from '@/adapters/out/url/url-param';
import { DEFAULT_OBJECT_CATEGORIES, OBJECT_CATEGORIES, type ObjectCategory } from '@/domain/settings/object-category';

export const OBJECTS_PARAM = 'objects';

/** Keeps the shown object categories in `?objects=`, e.g. `?objects=forests,water` (FR-FEAT-006). */
export class UrlObjectCategoryStore extends UrlCategoryStore<ObjectCategory> {
    constructor(window: UrlWindow) {
        super(window, OBJECTS_PARAM, OBJECT_CATEGORIES, DEFAULT_OBJECT_CATEGORIES);
    }
}
