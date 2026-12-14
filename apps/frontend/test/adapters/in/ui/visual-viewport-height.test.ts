// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { trackVisualViewportHeight } from '@/adapters/in/ui/visual-viewport-height';

describe('trackVisualViewportHeight', () => {
    it('publishes the height of the visual viewport and follows its changes (on-screen keyboard)', () => {
        const viewport = Object.assign(new EventTarget(), { height: 800.4 });
        const root = document.createElement('div');

        trackVisualViewportHeight({ visualViewport: viewport as unknown as VisualViewport }, root);
        expect(root.style.getPropertyValue('--visual-height')).toBe('800px');

        viewport.height = 412;
        viewport.dispatchEvent(new Event('resize'));
        expect(root.style.getPropertyValue('--visual-height')).toBe('412px');
    });

    it('leaves the root alone without visual viewport', () => {
        const root = document.createElement('div');

        trackVisualViewportHeight({ visualViewport: null }, root);

        expect(root.style.getPropertyValue('--visual-height')).toBe('');
    });
});
