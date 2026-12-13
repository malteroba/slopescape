import { describe, expect, it } from 'vitest';
import { readParam, replaceParam } from '@/adapters/out/url/url-param';
import { FakeUrlWindow } from '~/fakes/fake-url-window';

describe('url-param', () => {
    it('reads a parameter, null if missing', () => {
        const window = new FakeUrlWindow('https://example.test/?skiArea=a&runs=');

        expect(readParam(window.asWindow, 'skiArea')).toBe('a');
        expect(readParam(window.asWindow, 'runs')).toBe('');
        expect(readParam(window.asWindow, 'texture')).toBeNull();
    });

    it('sets and removes a parameter, keeping the others, by replacing the history entry', () => {
        const window = new FakeUrlWindow('https://example.test/?skiArea=a');

        replaceParam(window.asWindow, 'texture', 'slope');
        replaceParam(window.asWindow, 'texture', undefined);

        expect(window.replaced).toEqual(['https://example.test/?skiArea=a&texture=slope', 'https://example.test/?skiArea=a']);
    });

    it('leaves an unchanged URL alone', () => {
        const window = new FakeUrlWindow('https://example.test/?texture=slope');

        replaceParam(window.asWindow, 'texture', 'slope');
        replaceParam(window.asWindow, 'runs', undefined);

        expect(window.replaced).toEqual([]);
    });
});
