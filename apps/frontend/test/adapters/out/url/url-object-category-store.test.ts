import { describe, expect, it } from 'vitest';
import { UrlObjectCategoryStore } from '@/adapters/out/url/url-object-category-store';
import { OBJECT_CATEGORIES } from '@/domain/settings/object-category';
import { FakeUrlWindow } from '~/fakes/fake-url-window';

describe('UrlObjectCategoryStore (FR-FEAT-006)', () => {
    it('reads ?objects, an empty one as none and a missing one as the default', () => {
        const load = (query: string): unknown =>
            new UrlObjectCategoryStore(new FakeUrlWindow(`https://example.test/${query}`).asWindow).load();

        expect(load('?objects=water,golf')).toEqual(['water']);
        expect(load('?objects=')).toEqual([]);
        expect(load('')).toBeUndefined();
    });

    it('writes the categories and leaves the default (all) out', () => {
        const window = new FakeUrlWindow('https://example.test/?skiArea=a');
        const store = new UrlObjectCategoryStore(window.asWindow);

        store.save(['water']);
        expect(window.location.href).toBe('https://example.test/?skiArea=a&objects=water');

        store.save(OBJECT_CATEGORIES);
        expect(window.location.href).toBe('https://example.test/?skiArea=a');
    });
});
