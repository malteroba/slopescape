// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { KeyboardFlyInput } from '@/adapters/out/three/keyboard-fly-input';

function press(code: string, init: KeyboardEventInit = {}, target: EventTarget = window): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
}

function release(code: string): void {
    window.dispatchEvent(new KeyboardEvent('keyup', { code }));
}

describe('KeyboardFlyInput', () => {
    it('maps WASD, arrows and Q/E to axes', () => {
        const keyboard = new KeyboardFlyInput(window);
        press('KeyW');
        press('ArrowRight');
        press('KeyQ');
        expect(keyboard.input).toEqual({ forward: 1, right: 1, up: -1 });
        release('KeyW');
        release('ArrowRight');
        release('KeyQ');
        press('KeyS');
        press('KeyA');
        press('KeyE');
        expect(keyboard.input).toEqual({ forward: -1, right: -1, up: 1 });
        window.dispatchEvent(new Event('blur'));
    });

    it('cancels opposite keys out', () => {
        const keyboard = new KeyboardFlyInput(window);
        press('KeyW');
        press('ArrowDown');
        expect(keyboard.input.forward).toBe(0);
        window.dispatchEvent(new Event('blur'));
    });

    it('prevents the default action of fly keys only', () => {
        new KeyboardFlyInput(window);
        expect(press('ArrowUp').defaultPrevented).toBe(true);
        expect(press('KeyX').defaultPrevented).toBe(false);
        window.dispatchEvent(new Event('blur'));
    });

    it('reports Shift as fast', () => {
        const keyboard = new KeyboardFlyInput(window);
        press('ShiftLeft');
        expect(keyboard.fast).toBe(true);
        release('ShiftLeft');
        expect(keyboard.fast).toBe(false);
    });

    it('ignores keys with modifiers or typed into form fields', () => {
        const keyboard = new KeyboardFlyInput(window);
        press('KeyW', { metaKey: true });
        const select = document.createElement('select');
        document.body.append(select);
        press('ArrowDown', {}, select);
        expect(keyboard.input).toEqual({ forward: 0, right: 0, up: 0 });
        select.remove();
    });

    it('releases all keys when the window loses focus', () => {
        const keyboard = new KeyboardFlyInput(window);
        press('KeyW');
        press('ShiftLeft');
        window.dispatchEvent(new Event('blur'));
        expect(keyboard.input).toEqual({ forward: 0, right: 0, up: 0 });
        expect(keyboard.fast).toBe(false);
    });
});
