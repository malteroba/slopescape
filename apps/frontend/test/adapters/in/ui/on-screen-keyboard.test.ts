// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OnScreenKeyboard } from '@/adapters/in/ui/on-screen-keyboard';

class FakeViewport extends EventTarget {
    scale = 1;
    height = 800;
    resize(height: number): void {
        this.height = height;
        this.dispatchEvent(new Event('resize'));
    }
}

describe('OnScreenKeyboard', () => {
    let viewport: FakeViewport;
    let field: HTMLInputElement;
    let isTouch: boolean;
    let done: () => void;

    beforeEach(() => {
        vi.useFakeTimers();
        viewport = new FakeViewport();
        field = document.createElement('input');
        document.body.replaceChildren(field);
        isTouch = true;
        done = vi.fn();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    const keyboard = (): OnScreenKeyboard =>
        new OnScreenKeyboard({ document, visualViewport: viewport, innerWidth: 400, innerHeight: 800 } as unknown as Window, () => isTouch);

    it('does not wait without a keyboard', () => {
        keyboard().whenClosed(done);
        expect(done).toHaveBeenCalledTimes(1);
    });

    it('does not wait for a field on devices without an on-screen keyboard', () => {
        isTouch = false;
        const sut = keyboard();
        field.focus();
        sut.whenClosed(done);
        expect(done).toHaveBeenCalledTimes(1);
    });

    it('closes the keyboard and waits until the screen has settled', () => {
        const sut = keyboard();
        field.focus();
        viewport.resize(450);
        sut.whenClosed(done);
        expect(document.activeElement).not.toBe(field);

        vi.advanceTimersByTime(200);
        viewport.resize(700);
        vi.advanceTimersByTime(60);
        viewport.resize(800);
        vi.advanceTimersByTime(240);
        expect(done).not.toHaveBeenCalled();
        vi.advanceTimersByTime(10);
        expect(done).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(2000);
        expect(done).toHaveBeenCalledTimes(1);
    });

    it('notices the keyboard in browsers that shrink the window too', () => {
        const view = { document, visualViewport: viewport, innerWidth: 400, innerHeight: 800 };
        const resize = (height: number): void => {
            view.innerHeight = height;
            viewport.resize(height);
        };
        const sut = new OnScreenKeyboard(view as unknown as Window, () => isTouch);
        field.focus();
        resize(450);
        sut.whenClosed(done);
        // the keyboard starts to close late
        vi.advanceTimersByTime(400);
        expect(done).not.toHaveBeenCalled();
        resize(800);
        vi.advanceTimersByTime(250);
        expect(done).toHaveBeenCalledTimes(1);
    });

    it('goes on after a while if the browser reports nothing', () => {
        const sut = keyboard();
        viewport.height = 450;
        sut.whenClosed(done);
        vi.advanceTimersByTime(899);
        expect(done).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(done).toHaveBeenCalledTimes(1);
    });
});
