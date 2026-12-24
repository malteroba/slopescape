import type { FlyInput } from '@/domain/view/camera-fly';

type Axis = keyof FlyInput;

const KEY_BINDINGS: Readonly<Record<string, { axis: Axis; sign: 1 | -1 }>> = {
    KeyW: { axis: 'forward', sign: 1 },
    ArrowUp: { axis: 'forward', sign: 1 },
    KeyS: { axis: 'forward', sign: -1 },
    ArrowDown: { axis: 'forward', sign: -1 },
    KeyD: { axis: 'right', sign: 1 },
    ArrowRight: { axis: 'right', sign: 1 },
    KeyA: { axis: 'right', sign: -1 },
    ArrowLeft: { axis: 'right', sign: -1 },
    KeyE: { axis: 'up', sign: 1 },
    KeyQ: { axis: 'up', sign: -1 },
};

const FAST_KEYS = new Set(['ShiftLeft', 'ShiftRight']);

/**
 * Tracks the pressed fly keys (physical key positions, so independent of the keyboard layout).
 * Keys typed into form fields or combined with Ctrl/Alt/Meta are ignored.
 */
export class KeyboardFlyInput {
    private readonly pressed = new Set<string>();

    constructor(target: Window) {
        target.addEventListener('keydown', (event) => this.onKeyDown(event));
        target.addEventListener('keyup', (event) => this.pressed.delete(event.code));
        target.addEventListener('blur', () => this.pressed.clear());
    }

    get input(): FlyInput {
        const input: FlyInput = { forward: 0, right: 0, up: 0 };
        for (const code of this.pressed) {
            const binding = KEY_BINDINGS[code];
            if (binding) input[binding.axis] += binding.sign;
        }
        return input;
    }

    get fast(): boolean {
        return [...FAST_KEYS].some((code) => this.pressed.has(code));
    }

    private onKeyDown(event: KeyboardEvent): void {
        if (event.ctrlKey || event.altKey || event.metaKey || isEditable(event.target)) return;
        if (FAST_KEYS.has(event.code)) {
            this.pressed.add(event.code);
            return;
        }
        if (KEY_BINDINGS[event.code] === undefined) return;
        this.pressed.add(event.code);
        event.preventDefault();
    }
}

function isEditable(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    return target.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName);
}
