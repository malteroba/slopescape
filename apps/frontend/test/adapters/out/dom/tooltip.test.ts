// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type TooltipOptions, withTooltip } from '@/adapters/out/dom/tooltip';

describe('withTooltip', () => {
    let open: Set<Element>;
    let isKeyboard: boolean;

    // happy-dom has no popovers
    beforeEach(() => {
        open = new Set();
        isKeyboard = true;
        const { matches } = HTMLElement.prototype;
        vi.spyOn(HTMLElement.prototype, 'matches').mockImplementation(function (this: HTMLElement, selector: string) {
            if (selector === ':popover-open') return open.has(this);
            return selector === ':focus-visible' ? isKeyboard : matches.call(this, selector);
        });
        Object.assign(HTMLElement.prototype, {
            showPopover(this: HTMLElement) {
                open.add(this);
            },
            hidePopover(this: HTMLElement) {
                open.delete(this);
            },
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
        Reflect.deleteProperty(HTMLElement.prototype, 'showPopover');
        Reflect.deleteProperty(HTMLElement.prototype, 'hidePopover');
        document.body.replaceChildren();
    });

    const create = (options?: TooltipOptions): { element: HTMLElement; button: HTMLButtonElement; tooltip: HTMLElement } => {
        const button = document.createElement('button');
        const element = withTooltip(button, 'Why', options);
        document.body.append(element);
        return { element, button, tooltip: element.querySelector<HTMLElement>('[role="tooltip"]')! };
    };

    it('describes the element, each with a tooltip of its own', () => {
        const [first, second] = [create(), create()];
        expect(first.tooltip.textContent).toBe('Why');
        expect(first.button.getAttribute('aria-describedby')).toBe(first.tooltip.id);
        expect(second.tooltip.id).not.toBe(first.tooltip.id);
    });

    it.each([
        ['pointerenter', 'pointerleave'],
        ['focus', 'blur'],
    ])('shows on %s until %s', (show, hide) => {
        const { element, button, tooltip } = create();
        const target = show === 'focus' ? button : element;
        target.dispatchEvent(new PointerEvent(show, { pointerType: 'mouse' }));
        expect(open.has(tooltip)).toBe(true);
        // the finger of a tap
        target.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'touch' }));
        expect(open.has(tooltip)).toBe(true);
        target.dispatchEvent(new PointerEvent(hide, { pointerType: 'mouse' }));
        expect(open.has(tooltip)).toBe(false);
    });

    it('does not show with the focus of a click', () => {
        isKeyboard = false;
        const { button, tooltip } = create();
        button.dispatchEvent(new Event('focus'));
        expect(open.has(tooltip)).toBe(false);
    });

    it('shows with a tap only if asked to, and hides when something scrolls', () => {
        const plain = create();
        plain.button.click();
        expect(open.has(plain.tooltip)).toBe(false);

        const { button, tooltip } = create({ onTap: true });
        button.click();
        expect(open.has(tooltip)).toBe(true);
        document.dispatchEvent(new Event('scroll'));
        expect(open.has(tooltip)).toBe(false);
    });
});
