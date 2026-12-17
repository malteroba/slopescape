import { describe, expect, it } from 'vitest';
import { UrlLabelCategoryStore } from '@/adapters/out/url/url-label-category-store';
import { FakeUrlWindow } from '~/fakes/fake-url-window';

describe('UrlLabelCategoryStore', () => {
    it('reads ?labels, an empty one as none and a missing one as the default', () => {
        expect(new UrlLabelCategoryStore(new FakeUrlWindow('https://example.test/?labels=places,golf').asWindow).load()).toEqual([
            'places',
        ]);
        expect(new UrlLabelCategoryStore(new FakeUrlWindow('https://example.test/?labels=').asWindow).load()).toEqual([]);
        expect(new UrlLabelCategoryStore(new FakeUrlWindow('https://example.test/').asWindow).load()).toBeUndefined();
    });

    it('writes the categories and leaves the default (all but ski services, public transport and parking) out', () => {
        const window = new FakeUrlWindow('https://example.test/?skiArea=a');
        const store = new UrlLabelCategoryStore(window.asWindow);

        store.save(['peaks']);
        expect(window.location.href).toBe('https://example.test/?skiArea=a&labels=peaks');

        store.save(['places', 'restaurants', 'lift-stations', 'peaks']);
        expect(window.location.href).toBe('https://example.test/?skiArea=a');

        // ski services, public transport and parking are off by default
        store.save(['places', 'restaurants', 'ski-services', 'lift-stations', 'parking', 'public-transport', 'peaks']);
        expect(window.location.href).toBe(
            'https://example.test/?skiArea=a&labels=peaks%2Cplaces%2Crestaurants%2Cski-services%2Clift-stations%2Cpublic-transport%2Cparking'
        );
    });
});
