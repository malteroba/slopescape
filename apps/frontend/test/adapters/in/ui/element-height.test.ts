// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { trackElementHeight } from '@/adapters/in/ui/element-height';

afterEach(() => vi.unstubAllGlobals());

describe('trackElementHeight', () => {
    it('publishes the height at once and whenever it changes', () => {
        let resized: () => void = () => undefined;
        vi.stubGlobal(
            'ResizeObserver',
            class {
                constructor(callback: () => void) {
                    resized = callback;
                }
                observe = vi.fn();
            }
        );
        let height = 26;
        const element = document.createElement('div');
        Object.defineProperty(element, 'offsetHeight', { get: () => height });
        const root = document.createElement('div');

        trackElementHeight(element, root, '--attribution-height');
        expect(root.style.getPropertyValue('--attribution-height')).toBe('26px');

        height = 44;
        resized();
        expect(root.style.getPropertyValue('--attribution-height')).toBe('44px');
    });
});
