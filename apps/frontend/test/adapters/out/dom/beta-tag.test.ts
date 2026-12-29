// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BETA_NOTE, betaLabel, betaTag } from '@/adapters/out/dom/beta-tag';

describe('betaTag (FR-SNOW-005)', () => {
    let open: Set<Element>;

    // happy-dom has no popovers
    beforeEach(() => {
        open = new Set();
        const { matches } = HTMLElement.prototype;
        vi.spyOn(HTMLElement.prototype, 'matches').mockImplementation(function (this: HTMLElement, selector: string) {
            return selector === ':popover-open' ? open.has(this) : matches.call(this, selector);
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

    const create = (): { element: HTMLElement; tag: HTMLButtonElement; note: HTMLElement } => {
        const element = betaTag(document);
        document.body.append(element);
        return { element, tag: element.querySelector('button')!, note: element.querySelector<HTMLElement>('[role="tooltip"]')! };
    };

    it('is described by its own explanation', () => {
        const [first, second] = [create(), create()];
        expect(first.tag.textContent).toBe('Beta');
        expect(first.note.textContent).toBe(BETA_NOTE);
        expect(first.tag.getAttribute('aria-describedby')).toBe(first.note.id);
        expect(second.note.id).not.toBe(first.note.id);
    });

    it.each([
        ['pointerenter', 'pointerleave'],
        ['focus', 'blur'],
    ])('shows the explanation on %s until %s', (show, hide) => {
        const { element, tag, note } = create();
        const target = show === 'focus' ? tag : element;
        target.dispatchEvent(new PointerEvent(show, { pointerType: 'mouse' }));
        expect(open.has(note)).toBe(true);
        // the finger of a tap
        target.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'touch' }));
        expect(open.has(note)).toBe(true);
        target.dispatchEvent(new PointerEvent(hide, { pointerType: 'mouse' }));
        expect(open.has(note)).toBe(false);
    });

    it('shows it with a tap and hides it when something scrolls', () => {
        const { tag, note } = create();
        tag.click();
        expect(open.has(note)).toBe(true);
        document.dispatchEvent(new Event('scroll'));
        expect(open.has(note)).toBe(false);
    });

    it('follows a name', () => {
        expect(betaLabel(document, 'Snow reliability').textContent).toBe(`Snow reliabilityBeta${BETA_NOTE}`);
    });
});
