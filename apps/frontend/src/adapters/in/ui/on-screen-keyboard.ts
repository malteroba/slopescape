/** The keyboard takes at least this share of the screen; browser bars take less. */
const MIN_KEYBOARD_SHARE = 0.15;
/** A field left within this time may still have its keyboard on the screen. */
const RECENT_MS = 300;
/** The screen counts as settled once its size has not changed for this time. */
const SETTLED_MS = 120;
/** Never wait longer, whatever the browser reports. */
const MAX_WAIT_MS = 700;

/**
 * Lets animations wait until the on-screen keyboard has closed: two movements at once, the screen growing and a sheet
 * sliding in, look clumsy. Chrome and Safari shrink only the visual viewport, others the window too, so a text field that
 * has just been left counts as well.
 */
export class OnScreenKeyboard {
    private leftFieldAt = -Infinity;

    constructor(
        private readonly window: Window,
        /** Devices with an on-screen keyboard. */
        private readonly isTouch: () => boolean
    ) {
        window.document.addEventListener('focusout', (event) => {
            if (isTextField(event.target)) this.leftFieldAt = performance.now();
        });
    }

    /** Closes the keyboard and calls back when the screen has settled; at once (synchronously) if there is none. */
    whenClosed(callback: () => void): void {
        const { document, visualViewport } = this.window;
        const field = document.activeElement;
        if (isTextField(field)) field.blur();
        const isClosing = this.coversScreen() || performance.now() - this.leftFieldAt < RECENT_MS;
        if (!visualViewport || !this.isTouch() || !isClosing) {
            callback();
            return;
        }
        let settled: ReturnType<typeof setTimeout>;
        const finish = (): void => {
            clearTimeout(settled);
            clearTimeout(limit);
            visualViewport.removeEventListener('resize', wait);
            callback();
        };
        const wait = (): void => {
            clearTimeout(settled);
            settled = setTimeout(() => {
                // not closed yet: the next change of the size or the limit goes on
                if (!this.coversScreen()) finish();
            }, SETTLED_MS);
        };
        const limit = setTimeout(finish, MAX_WAIT_MS);
        visualViewport.addEventListener('resize', wait);
        wait();
    }

    private coversScreen(): boolean {
        const { visualViewport, innerHeight } = this.window;
        return visualViewport !== null && visualViewport.height * visualViewport.scale < (1 - MIN_KEYBOARD_SHARE) * innerHeight;
    }
}

const isTextField = (target: unknown): target is HTMLInputElement => target instanceof HTMLInputElement;
