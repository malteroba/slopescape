// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { DomSidePanelToggle } from '@/adapters/in/ui/dom-side-panel-toggle';

describe('DomSidePanelToggle (FR-SEARCH-020)', () => {
    it('starts closed and opens and closes the panel', () => {
        const root = document.createElement('div');
        const button = document.createElement('button');
        new DomSidePanelToggle(button, root, 'ski-area-info');
        const state = (): unknown[] => [
            root.classList.contains('side-panel-open'),
            button.getAttribute('aria-expanded'),
            button.getAttribute('aria-label'),
        ];

        expect(button.getAttribute('aria-controls')).toBe('ski-area-info');
        expect(state()).toEqual([false, 'false', 'Show the ski area details']);

        button.click();
        expect(state()).toEqual([true, 'true', 'Hide the ski area details']);

        button.click();
        expect(state()).toEqual([false, 'false', 'Show the ski area details']);
    });
});
