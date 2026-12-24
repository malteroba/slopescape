import { UrlCategoryStore } from '@/adapters/out/url/url-category-store';
import type { UrlWindow } from '@/adapters/out/url/url-param';
import { DEFAULT_LABEL_CATEGORIES, LABEL_CATEGORIES, type LabelCategory } from '@/domain/map-data/label-category';

export const LABELS_PARAM = 'labels';

/** Keeps the shown label categories in `?labels=`, e.g. `?labels=peaks`. */
export class UrlLabelCategoryStore extends UrlCategoryStore<LabelCategory> {
    constructor(window: UrlWindow) {
        super(window, LABELS_PARAM, LABEL_CATEGORIES, DEFAULT_LABEL_CATEGORIES);
    }
}
