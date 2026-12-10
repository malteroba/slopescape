// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { DomViewControls } from '@/adapters/in/ui/dom-view-controls';

describe('DomViewControls', () => {
    it('resets the view when the reset button is clicked', () => {
        const button = document.createElement('button');
        let calls = 0;
        new DomViewControls(button, { execute: () => calls++ }).start();

        button.click();

        expect(calls).toBe(1);
    });
});
